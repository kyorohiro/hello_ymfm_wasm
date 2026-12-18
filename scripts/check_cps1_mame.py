# SPDX-License-Identifier: BSD-3-Clause
"""Run an original Z80 I/O fixture in MAME with temporary blank ROM regions."""
import math
import struct
import subprocess
import wave
import json
import os
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

scripts = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp) / 'sf2ce'
    folder.mkdir()
    xml = subprocess.check_output(['mame', 'sf2ce', '-listxml'], cwd=tmp)
    machine = ET.fromstring(xml).find("./machine[@name='sf2ce']")
    for rom in machine.findall('rom'):
        data = bytearray(int(rom.attrib['size']))
        region = rom.attrib['region']
        if region == 'maincpu' and rom.attrib['offset'] == '0':
            # Big-endian stack, reset vector and BRA.S self, word-swapped.
            data[:10] = bytes.fromhex('ff00 00ff 0000 0800 fe60')
        if region == 'audiocpu':
            # Disable interrupts, leave time for Lua setup, then write the bus.
            program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb')
            # Independent bus script for the two original Tetorica demo voices.
            # Load the first FM patch twice, then switch to the second.
            # Driver 4.25 visits OKI1 before FM1.
            io = [(0xf004,1),(0xf006,1),(0xf002,0x81),(0xf002,0x11)]
            addresses = [0x20] + [base+8*slot for base in (64,128,160,192,224,96)
                                  for slot in range(4)]
            common = [31]*4 + [0]*8 + [15]*4
            first = [199,1,1,1,1] + common + [18,127,127,127]
            second = [228,3,1,1,1] + common + [16,127,21,127]
            for patch in (first[:-4],first[:-4],second):
                for reg, value in zip(addresses[:len(patch)],patch,strict=True):
                    io.extend([(0xf000,reg),(0xf001,value)])
            io.extend([(0xf000,0x28),(0xf001,0x0e),(0xf000,0x30),(0xf001,0),
                       (0xf000,8),(0xf001,120)])
            for address, value in io:
                program.extend([0x3e,value,0x32,address & 255,0xf0])
            program.extend(bytes.fromhex('3a 02f0 76'))
            data[:len(program)] = program
        (folder / rom.attrib['name']).write_bytes(data)
    audio = folder / machine.find("rom[@region='audiocpu']").attrib['name']
    env = {k:v for k,v in os.environ.items() if not k.startswith('CPS1_')}
    env['SDL_VIDEO_DRIVER']='dummy'
    def run(*options, **probes):
        result = subprocess.run(['mame','sf2ce','-noreadconfig','-rompath',tmp,'-bench','2',*options,
            '-autoboot_delay','0','-autoboot_script',str(scripts / 'capture_cps1_bus.lua')],
            cwd=tmp, env={**env,**probes}, capture_output=True, text=True, timeout=45)
        if result.returncode:
            raise RuntimeError(result.stdout[-1000:] + result.stderr[-1000:])
        return result.stdout

    log = Path(tmp)/'bus.log'
    log.write_text(run())
    trace = Path(tmp)/'trace.json'
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    capture = json.loads(trace.read_bytes())
    bus = capture['bus']
    assert [(e['address'],e['value']) for e in bus[:-1]] == io
    assert all(e['access']=='W' for e in bus[:-1])
    assert bus[-1]['access']=='R' and bus[-1]['address']==0xf002
    assert len(capture['writes'])==72
    config = Path(tmp)/'score.json'
    source = 'TRACK FM1\nINSTR 0\nINSTR 0\nINSTR 1\nNOTE 13, 1\nEND\nTRACK OKI1\nINSTR 0\nNOTE 12, 1\nEND'
    config.write_text(json.dumps(dict(source=source,ticks=1)))
    compare = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                             capture_output=True,text=True)
    if compare.returncode!=1 or not compare.stdout:
        raise RuntimeError(compare.stderr)
    report = json.loads(compare.stdout)
    assert report['matchedPrefix']==72 and report['firstWriteMismatch'] is None
    assert report['firstTimingMismatch'] and report['maxPrefixDeltaSamples']>0
    print('Synthetic MAME',capture['mame'],'bus events',len(bus),'matched writes',
          report['matchedPrefix'],'max delta samples',report['maxPrefixDeltaSamples'])

    # Second fixture. IM 1 dispatches to $0038. Keep the score cursor in HL.
    def ym(reg, value):
        return bytes([0x3e,reg,0x32,0x00,0xf0,0x3e,value,0x32,0x01,0xf0])
    data = bytearray(audio.stat().st_size)
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 21 1940 ed56')
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    assert len(boot)<0x38
    data[:len(boot)] = boot
    # Read next opcode. END stops timer B, INSTR consumes an operand,
    # NOTE $2D or $2E selects a KC. Only the synthetic score is accepted.
    note = bytes.fromhex('d62d 87 c60e 47 3e28 3200f0 78 3201f0 1802')
    resume = ym(0x14,0x2a) + bytes.fromhex('fb ed4d')
    body = bytes([0xfe,8,0x28,len(note)]) + note + bytes.fromhex('7e23') + resume
    handler = (bytes.fromhex('7e 23 fe17 28') + bytes([len(body)]) + body
               + ym(0x14,0x20) + bytes.fromhex('ed4d'))
    data[0x38:0x38+len(handler)] = handler
    song = subprocess.check_output(['node','--input-type=module','-e',r'''
        import {assembleSong} from './docs/synth-cps1/sequencer/assembler.js';
        const source = 'TRACK FM1\nINSTR 0\nNOTE 13, 1\nNOTE 14, 1\nEND';
        process.stdout.write(assembleSong(source,{version:'4.25',base:0x4000}));
    '''],cwd=scripts.parent)
    assert song[25:] == bytes.fromhex('08 00 2d 2e 17')
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='401D'))
    timer = json.loads(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    vectors = [e for e in timer['bus'] if e['port']=='vectorRead']
    reads = [e for e in timer['bus'] if e['port']=='scoreRead']
    assert len(vectors)==4 and all(e['address']==e['z80Pc']==0x38 for e in vectors)
    assert [e['address'] for e in reads]==list(range(0x4019,0x401e))
    assert bytes(e['value'] for e in reads)==song[25:]
    assert [e['vectorEvent'] for e in reads]==[vectors[i]['id'] for i in (0,0,1,2,3)]
    assert [(e['register'],e['value'],e.get('lastScoreAddress')) for e in timer['writes']]==[
        (0x12,200,None),(0x14,10,None),(0x14,42,0x401a),(0x28,14,0x401b),
        (0x14,42,0x401b),(0x28,16,0x401c),(0x14,42,0x401c),(0x14,32,0x401d)]
    times = [int(e['attoseconds']) for e in vectors]
    intervals = [(b-a)/10**15 for a,b in zip(times,times[1:])]
    assert all(15.9 < dt < 16.1 for dt in intervals)
    print('Synthetic timer B vector intervals (ms)',[round(dt,6) for dt in intervals],
          'score reads',len(reads),'matched writes',len(timer['writes']))

    def assemble(source):
        return subprocess.check_output(['node','--input-type=module','-e',"""
            import {assembleSong} from './docs/synth-cps1/sequencer/assembler.js';
            process.stdout.write(assembleSong(process.argv[1],{version:'4.25',base:0x4000}));
        """,source],cwd=scripts.parent)

    # Third fixture. B/C count wait/gate, DE holds the 8.8 tempo increment,
    # HL walks the score. Only the two encoded durations and half gate below.
    source = 'TRACK FM1\nTEMPO 256\nGATE 128\nNOTE 13, 1\nTEMPO 128\nNOTE 14, 2\nEND'
    song = assemble(source)
    assert song[25:] == bytes.fromhex('05 0100 06 80 2d 05 0080 4e 17')
    data = bytearray(audio.stat().st_size)
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 21 1940 ed56')
            + bytes.fromhex('11 0001 af 3205d0')  # DE=256, clear fractional carry
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    assert len(boot)<0x38
    data[:len(boot)] = boot
    # Write fields then mark tick completion at D004. END also publishes zeroes.
    publish = bytes.fromhex('78 3200d0 79 3201d0 ed5302d0 af 3204d0')
    end = publish + ym(0x14,0x20) + bytes.fromhex('ed4d')
    # Parse TEMPO, skip the known GATE 128 if present, decode 3 or 6 ticks.
    decode = bytes.fromhex('5623 5e23 7e23 fe06 2004 7e23 7e23 fe2d 0603 2802 0606 48 cb39')
    # Jump to END if the next opcode was $17.
    load = bytes.fromhex('7e23 fe17 28') + bytes([len(decode+publish+resume)]) + decode
    # Decrement nonzero gate. Fetch if wait was zero or reaches zero.
    count = bytes.fromhex('79 b7 2801 0d 78 b7 2803 05') + bytes([0x20,len(load)])
    # With DE=128 only every second IRQ produces carry and advances the track.
    tick = count + load + publish
    handler = (bytes.fromhex('7a b7 2009 3a05d0 83 3205d0') + bytes([0x30,len(tick)])
               + tick + resume + end)
    data[0x38:0x38+len(handler)] = handler
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D005',
                       CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='4023'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    bus = json.loads(trace.read_bytes())['bus']
    vectors = [e['id'] for e in bus if e['port']=='vectorRead']
    ticks = [vectors.index(e['vectorEvent']) for e in bus if e['address']==0xd004]
    assert len(vectors)==16 and ticks==[0,1,2,3,5,7,9,11,13,15], ticks[:20]
    assert bytes(e['value'] for e in bus if e['port']=='scoreRead')==song[25:]
    ram = dict(slot='FM1',compareVectors=True,boundary=0xd004,wait=[0xd000],gate=[0xd001],tempo=[0xd002,0xd003])
    config.write_text(json.dumps(dict(source=source,ticks=10,ramMap=ram)))
    report = json.loads(subprocess.check_output(['node',scripts/'compare_cps1_sequence.mjs',trace,config]))
    assert report['matchedTicks']==10 and report['firstMismatch'] is None
    print('Synthetic RAM',len(vectors),'vectors, matched wait/gate/tempo ticks',report['matchedTicks'])

    # Fourth fixture. EXX gives FM1 and FM2 separate BC/DE/HL register sets.
    # Both finish on tick 12. Only absolute LOOP and the two notes are decoded.
    source = ('TRACK FM1\nTEMPO 256\na:\nNOTE 13, 1\nLOOP 0, 3, a\nEND\n'
              'TRACK FM2\nb:\nNOTE 14, 2\nLOOP 1, 1, b\nEND')
    song = assemble(source)
    assert song[25:]==bytes.fromhex('05 0100 2d 0e 03 401c 17 4e 0f 01 4022 17')
    data = bytearray(audio.stat().st_size)
    # Start via JP to leave the IM1 vector free. Read the tempo bytes at boot.
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 ed56')
            + bytes.fromhex('110000 211940 23 7e23 3221d0 7e23 3220d0')
            + bytes.fromhex('d9 010000 110000 212240 d9')
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    data[:3] = bytes.fromhex('c3 0002')
    data[0x200:0x200+len(boot)] = boot
    # B wait, C gate, D remaining, E ended, HL next PC. Publish marker last.
    def update(offset):
        return bytes.fromhex('cd0001 78 32') + bytes([offset,0xd0,0x79,0x32,offset+1,0xd0,
            0x7a,0x32,offset+2,0xd0,0x22,offset+3,0xd0,0x7b,0x32,offset+5,0xd0])
    handler = (update(0) + b'\xd9' + update(16) + bytes.fromhex('d9 7b 3222d0 b7')
               + bytes([0x20,len(resume)]) + resume + ym(0x14,0x20) + bytes.fromhex('ed4d'))
    data[0x38:0x38+len(handler)] = handler
    # Down-count gate and wait, then fetch. For LOOP, load count on first
    # visit, decrement thereafter. Skip target on exit and consume END.
    count = bytes.fromhex('79 b7 2801 0d 78 b7 2802 05 c0')
    loop = bytes.fromhex('7a b7 2003 56 1801 15 23 7a b7 2007 2323 7e23 1e01 c9 7e23 6e 67 7e23')
    note = bytes.fromhex('fe2d 0603 2802 0606 48 0d c9')
    routine = count + bytes.fromhex('7e23 fe20') + bytes([0x30,len(loop)]) + loop + note
    data[0x100:0x100+len(routine)] = routine
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D022',
                       CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='4027'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    # Independently check which track fetched score bytes at each interrupt.
    # A waiting track still publishes RAM but does not fetch a command.
    visits = []
    for event in json.loads(trace.read_bytes())['bus']:
        if event['port']=='vectorRead':
            visits.append([])
        if event['port']=='scoreRead' and visits:
            slot = 'FM1' if event['address']<0x4022 else 'FM2'
            if not visits[-1] or visits[-1][-1]!=slot:
                visits[-1].append(slot)
    assert visits==[['FM1','FM2'] if t%6==0 else ['FM1'] if t%3==0 else []
                    for t in range(13)], visits

    def mapping(slot,addr,n):
        return dict(slot=slot,marker=addr+5,wait=[addr],gate=[addr+1],
                    pc=[addr+3,addr+4],loops={n:[addr+2]})
    ram = dict(compareVectors=True,boundary=0xd022,tempo=[0xd020,0xd021],
               tracks=[mapping('FM2',0xd010,1),mapping('FM1',0xd000,0)])
    config.write_text(json.dumps(dict(source=source,ticks=13,ramMap=ram)))
    result = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    report=json.loads(result.stdout)
    assert report['matchedTicks']==13 and report['firstMismatch'] is None
    print('Synthetic FM1/FM2 order, next PC and loop counters matched',report['matchedTicks'],'ticks')

    # Fifth fixture exercises the four absolute LOOP slots on a single track.
    source = """TRACK FM1
TEMPO 256
zero:
NOTE 12, 1
LOOP 0, 0, zero
outer:
NOTE 13, 1
inner:
NOTE 14, 1
LOOP 1, 1, inner
LOOP 2, 1, outer
again:
NOTE 15, 1
LOOP_BREAK 3, $20, done
NOTE 16, 1
LOOP 3, 2, again
done:
NOTE 17, 1
END"""
    song = assemble(source)
    assert song[25:]==bytes.fromhex('05 0100 2c 0e00401c 2d 2e 0f014022 10014021 '
                                   '2f 15204035 30 1102402b 31 17')
    data = bytearray(audio.stat().st_size)
    # Clear four counters and flags, then consume the fixed TEMPO at startup.
    boot = (bytes.fromhex('f3 01 0000 0b 78 b1 20 fb 31 ffd7 ed56')
            + bytes.fromhex('af 2100d0 0605 7723 10fc 211940 23 7e23 3221d0 7e23 3220d0')
            + ym(0x12,200) + ym(0x14,10) + bytes.fromhex('fb 76 18 fd'))
    data[:3] = bytes.fromhex('c3 0002')
    data[0x200:0x200+len(boot)] = boot

    # Small Z80 routine for duration selector 1, LOOP, LOOP_BREAK and END.
    # HL = next opcode, BC = wait/gate, DE = address of chosen counter.
    code = bytearray()
    labels, jumps = {}, []
    def emit(hex_bytes):
        code.extend(bytes.fromhex(hex_bytes))
    def label(name):
        labels[name] = len(code)
    def jump(op, target):
        jumps.append((len(code)+1,target))
        code.extend([op,0])
    def install_routine():
        for pos,target in jumps:
            displacement = labels[target]-pos-1
            assert -128<=displacement<=127
            code[pos] = displacement & 255
        data[0x100:0x100+len(code)] = code

    emit('79 b7 2801 0d 78 b7 2803 05')
    jump(0x20,'publish')
    label('fetch')
    emit('7e23 fe17')
    jump(0x28,'end')
    emit('fe20')
    jump(0x30,'note')
    emit('d60e fe04')
    jump(0x30,'break')
    emit('5f 16d0 1a b7')  # read selected counter
    jump(0x20,'decrement')
    emit('7e')
    jump(0x18,'store')
    label('decrement')
    emit('3d')
    label('store')
    emit('12 23 b7')
    jump(0x20,'target')
    emit('2323')
    jump(0x18,'fetch')
    label('break')
    emit('e603 5f 16d0 1a fe01')
    jump(0x28,'take')
    emit('232323')
    jump(0x18,'fetch')
    label('take')
    emit('af 12 3a04d0 e697 b6 3204d0 23')  # clear slot, merge flags
    label('target')
    emit('7e23 6e 67')
    jump(0x18,'fetch')
    label('note')
    emit('3a04d0 e620 0603 2801 05 48 0d')  # 3 or 2 ticks, gate=wait-1
    label('publish')
    emit('af c9')
    label('end')
    emit('3e01 c9')
    install_routine()
    # Preserve the completion flag during publication. Stop on END.
    handler = (bytes.fromhex('cd0001 f5 78 3205d0 79 3206d0 2207d0 f1 3209d0 b7')
               + bytes([0x20,len(resume)]) + resume + ym(0x14,0x20) + bytes.fromhex('ed4d'))
    data[0x38:0x38+len(handler)] = handler
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D021',
                       CPS1_SCORE_FIRST='4019',CPS1_SCORE_LAST='4036'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    bus = json.loads(trace.read_bytes())['bus']
    ram = dict(slot='FM1',compareVectors=True,boundary=0xd009,wait=[0xd005],gate=[0xd006],
               pc=[0xd007,0xd008],noteFlags=[0xd004],tempo=[0xd020,0xd021],
               loops={n:[0xd000+n] for n in range(4)})
    config.write_text(json.dumps(dict(source=source,ticks=39,ramMap=ram)))
    result = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    assert json.loads(result.stdout)['matchedTicks']==39
    assert [e['value'] for e in bus if e['address']==0xd009]==[0]*38+[1]
    # Verify all intermediate opcodes, including several on the same tick.
    fetched = {}
    tick = -1
    for event in bus:
        if event['port']=='vectorRead':
            tick += 1
        if event['port']=='scoreRead' and event['z80Pc']==0x101+labels['fetch']:
            fetched.setdefault(tick,[]).append(event['value'])
    assert fetched=={0:[0x2c],3:[0xe,0x2d],6:[0x2e],9:[0xf,0x2e],12:[0xf,0x10,0x2d],
                     15:[0x2e],18:[0xf,0x2e],21:[0xf,0x10,0x2f],24:[0x15,0x30],
                     27:[0x11,0x2f],30:[0x15,0x30],33:[0x11,0x2f],36:[0x15,0x31],38:[0x17]}, fetched
    print('Synthetic zero, nested LOOP and LOOP_BREAK matched 39 ticks and',sum(map(len,fetched.values())),'fetches')

    # Sixth fixture. Exercise audition policy, not a claim about game tie handling.
    source = """TRACK FM1
TEMPO 256
INSTR 0
GATE 255
NOTE 13, 1
GATE 85
NOTE 13, 1
GATE 86
NOTE 14, 1
GATE 0
NOTE 14, 1
GATE 128
NOTE 13, 1
TOGGLE_TIE
NOTE 13, 1
NOTE 14, 1
TOGGLE_TIE
NOTE 14, 1
NOTE 13, 1
END"""
    song = assemble(source)
    assert song[25:]==bytes.fromhex('05 0100 0800 06ff 2d 0655 2d 0656 2e 0600 2e '
                                   '0680 2d 01 2d 2e 01 2e 2d 17')
    # Same boot, publish routine and IM 1 layout as fixture five. Skip INSTR 0.
    # D holds the factor, E the previous tie bit, D000 arms gate expiry.
    code, labels, jumps = bytearray(), {}, []
    emit('79 b7')
    jump(0x28,'release')
    emit('0d')
    jump(0x20,'wait')
    label('release')
    emit('3a00d0 b7')
    jump(0x28,'wait')
    emit('3d 3200d0')
    code.extend(ym(8,0))
    label('wait')
    emit('78 b7')
    jump(0x28,'init')
    emit('05')
    jump(0x20,'publish')
    jump(0x18,'fetch')
    label('init')
    emit('2323 1e00')
    label('fetch')
    emit('7e23 fe17')
    jump(0x28,'end')
    emit('fe06')
    jump(0x20,'toggle')
    emit('5623')
    jump(0x18,'fetch')
    label('toggle')
    emit('fe01')
    jump(0x20,'note')
    emit('3a04d0 ee40 3204d0')
    jump(0x18,'fetch')
    label('note')
    # Count the two possible carries in factor + factor + factor.
    emit('0603 0e00 7a 82 3001 0c 82 3001 0c')
    # Previous tie prevents attack. Current tie inhibits gate expiry.
    emit('7b b7')
    jump(0x20,'legato')
    code.extend(ym(8,0x78))
    label('legato')
    emit('3a04d0 5f b7')
    jump(0x20,'publish')
    emit('3e01 0c 0d 2801 3c 3200d0')  # one release if C=0, two otherwise
    label('publish')
    emit('af c9')
    label('end')
    emit('3e01 c9')
    install_routine()
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D021'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    timer = json.loads(trace.read_bytes())
    vectors = [e['id'] for e in timer['bus'] if e['port']=='vectorRead']
    keys = [(vectors.index(w['vectorEvent']),w['value']) for w in timer['writes'] if w['register']==8]
    assert len(vectors)==28 and keys==[(0,120),(2,0),(3,0),(3,120),(4,0),(6,120),(7,0),(8,0),(9,120),(10,0),
                                      (12,120),(13,0),(14,0),(15,120),(22,0),(23,0),(24,120),(25,0),(26,0)], keys[:30]
    ram = dict(slot='FM1',compareVectors=True,compareKeys=True,boundary=0xd009,
               wait=[0xd005],gate=[0xd006],pc=[0xd007,0xd008],noteFlags=[0xd004],
               tempo=[0xd020,0xd021])
    config.write_text(json.dumps(dict(source=source,ticks=28,ramMap=ram)))
    result = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    assert json.loads(result.stdout)['matchedTicks']==28
    print('Synthetic gate rounding and tie articulation matched 28 ticks and',len(keys),'key writes')

    # Seventh fixture. NOTE 14 is on a KC octave boundary. DE retains the
    # chosen gate (0 or 1 tick) and whether BEND can update a held pitch.
    source = """TRACK FM1
TEMPO 256
INSTR 0
BEND 3
PORTAMENTO 0
GATE 0
NOTE 14, 1
BEND 127
REST 1
BEND 128
REST 1
BEND 255
REST 1
BEND 4
GATE 128
NOTE 14, 1
BEND 252
PORTAMENTO 0
NOTE 14, 1
BEND 0
PORTAMENTO 0
NOTE 14, 1
BEND 12
END"""
    song = assemble(source)
    assert song[25:]==bytes.fromhex('050100 0800 0c03 0d00 0600 2e 0c7f 20 0c80 20 0cff 20 '
                                   '0c04 0680 2e 0cfc 0d00 2e 0c00 0d00 2e 0c0c 17')
    # For this one base pitch choose KC $0E on negative bend, $10 otherwise.
    # Preserve all eight bits of the operand for KF, including repeated writes.
    pitch = bytes.fromhex('3e28 3200f0 3a00d0 e680 3e10 2802 3e0e 3201f0 '
                          '3e30 3200f0 3a00d0 3201f0 c9')
    data[0x300:0x300+len(pitch)] = pitch
    code, labels, jumps = bytearray(), {}, []
    emit('7b b7')
    jump(0x28,'wait')
    emit('1d 79 b7 2801 0d')
    code.extend(ym(8,0))
    label('wait')
    emit('78 b7')
    jump(0x28,'init')
    emit('05')
    jump(0x20,'publish')
    jump(0x18,'fetch')
    label('init')
    emit('2323 110000')  # skip INSTR, initialize DE
    label('fetch')
    emit('7e23 fe17 2003 3e01 c9 fe0c')
    jump(0x20,'portamento')
    emit('7e23 3200d0')  # Latch until NOTE
    jump(0x18,'fetch')
    label('portamento')
    emit('fe0d')
    jump(0x20,'gate')
    emit('7e23 3201d0')
    jump(0x18,'fetch')
    label('gate')
    emit('fe06')
    jump(0x20,'duration')
    emit('7e23 07 57')  # 0 or 128 rotated to 0 or 1
    jump(0x18,'fetch')
    label('duration')
    emit('0603 0e00 fe20')
    jump(0x28,'publish')
    emit('4a 5a 1c cd0003')
    code.extend(ym(8,0x78))
    label('publish')
    emit('af c9')
    install_routine()
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D021'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    timer = json.loads(trace.read_bytes())
    vectors = [e['id'] for e in timer['bus'] if e['port']=='vectorRead']
    writes = [(vectors.index(w['vectorEvent']),w['register'],w['value'])
              for w in timer['writes'] if w['register'] in (8,40,48)]
    assert len(vectors)==22 and writes==[
        (0,40,16),(0,48,3),(0,8,120),(1,8,0),
        (12,40,16),(12,48,4),(12,8,120),(13,8,0),(14,8,0),
        (15,40,14),(15,48,252),(15,8,120),(16,8,0),(17,8,0),
        (18,40,16),(18,48,0),(18,8,120),(19,8,0),(20,8,0)], writes[:30]
    ram.update(comparePitch=True,bendRaw=[0xd000],portamentoRate=[0xd001])
    config.write_text(json.dumps(dict(source=source,ticks=22,ramMap=ram)))
    result = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    assert json.loads(result.stdout)['matchedTicks']==22
    print('Synthetic bend latch matched 22 ticks and',len(writes),'pitch/key writes')

    # Eighth fixture. Demo instrument 1, algorithm 4. Track the three raw
    # operands separately. Only the initial MASTER_VOL 127 precedes an attack here.
    source = """TRACK FM1
TEMPO 256
VOL 127
PAN 16
MASTER_VOL 127
INSTR 1
GATE 0
NOTE 14, 1
VOL 96
PAN 0
REST 1
MASTER_VOL 0
REST 1
VOL 0
PAN 32
REST 1
VOL 127
PAN 16
MASTER_VOL 127
END"""
    song = assemble(source)
    assert song[25:]==bytes.fromhex('050100 077f 1810 1a7f 0801 0600 2e 0760 1800 20 '
                                   '1a00 20 0700 1820 20 077f 1810 1a7f 17')
    # INSTR programs the voice. NOTE writes the four TL values.
    patch = b''.join(ym(r,v) for r,v in zip(addresses[:-4],second[:-4],strict=True)) + b'\xc9'
    data[0x400:0x400+len(patch)] = patch
    levels = b''.join(ym(r,v) for r,v in zip(addresses[-4:],second[-4:],strict=True)) + b'\xc9'
    data[0x500:0x500+len(levels)] = levels
    # PAN 0/16/32 indexes the three routes, retaining FB=4 and ALG=4.
    pan = bytes.fromhex('3e20 3200f0 3a01d0 b7 3e64 280b 3a01d0 fe10 3ee4 2802 3ea4 3201f0 c9')
    data[0x540:0x540+len(pan)] = pan
    # E=2 arms one GATE 0 release, E=1 keeps the patch initialized.
    code, labels, jumps = bytearray(), {}, []
    emit('78 b7')
    jump(0x28,'init')
    emit('7b fe02')
    jump(0x20,'normal')
    emit('1d')
    code.extend(ym(8,0))
    label('normal')
    emit('78 b7')
    jump(0x28,'init')
    emit('05')
    jump(0x20,'publish')
    jump(0x18,'fetch')
    label('init')
    emit('1e00')
    label('fetch')
    emit('7e23 fe17 2003 3e01 c9 fe07')
    jump(0x20,'pan')
    emit('7e23 3200d0')
    jump(0x18,'fetch')
    label('pan')
    emit('fe18')
    jump(0x20,'master')
    emit('7e23 3201d0 7b b7 c44005')
    jump(0x18,'fetch')
    label('master')
    emit('fe1a')
    jump(0x20,'instrument')
    emit('7e23 3202d0')
    jump(0x18,'fetch')
    label('instrument')
    emit('fe08')
    jump(0x20,'duration')
    emit('232323 cd0004 1e01')  # consume INSTR operand and fixed GATE 0
    jump(0x18,'fetch')
    label('duration')
    emit('0603 fe20')
    jump(0x28,'publish')
    emit("1e02 cd0005")
    code.extend(ym(0x28,16)+ym(0x30,0)+ym(8,0x78))
    label('publish')
    emit('af c9')
    install_routine()
    data[0x4000:0x4000+len(song)] = song
    audio.write_bytes(data)
    log.write_text(run(CPS1_VECTOR='0038',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D021'))
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    timer = json.loads(trace.read_bytes())
    vectors = [e['id'] for e in timer['bus'] if e['port']=='vectorRead']
    changes = [(vectors.index(w['vectorEvent']),w['register'],w['value'])
               for w in timer['writes'] if w['register'] not in (0x12,0x14)]
    assert len(vectors)==13 and changes==[
        *((0,r,v) for r,v in zip(addresses,second,strict=True)),
        (0,40,16),(0,48,0),(0,8,120),(1,8,0),(3,32,100),
        (9,32,164),(12,32,228)
    ], changes[:40]
    ram = dict(slot='FM1',compareVectors=True,compareKeys=True,comparePitch=True,compareLevels=True,
               boundary=0xd009,wait=[0xd005],gate=[0xd006],pc=[0xd007,0xd008],
               volume=[0xd000],pan=[0xd001],masterVolume=[0xd002],tempo=[0xd020,0xd021])
    config.write_text(json.dumps(dict(source=source,ticks=13,ramMap=ram)))
    result = subprocess.run(['node',scripts/'compare_cps1_sequence.mjs',trace,config],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    assert json.loads(result.stdout)['matchedTicks']==13
    print('Synthetic volume, pan and master latch matched 13 ticks and 12 route/TL/pitch/key writes')

    # Ninth fixture. Two original ADPCM ranges with clearly separated end
    # times. A short phrase ending while the long one survives distinguishes
    # a rejected busy request from successful replacement.
    sample = bytearray(0x40000)
    for phrase,start,size in [(1,0x400,512),(11,0x800,64)]:
        offset = phrase*8
        sample[offset:offset+6] = start.to_bytes(3,'big')+(start+size-1).to_bytes(3,'big')
        sample[start:start+size] = bytes.fromhex('123489ab')*(size//4)
    for rom in machine.findall("rom[@region='oki']"):
        start = int(rom.attrib['offset'],16)
        (folder/rom.attrib['name']).write_bytes(sample[start:start+int(rom.attrib['size'])])
    bank = Path(tmp)/'synthetic.rom'
    bank.write_bytes(sample)
    program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb 3e01 3206f0')
    def oki(*commands):
        for value in commands:
            program.extend([0x3e,value,0x32,2,0xf0])
        program.extend(bytes.fromhex('3a02f0'))  # read status
    def wait_oki():
        program.extend(bytes.fromhex('01 8813 0b 78 b1 20 fb'))  # ~36 ms
        oki()
    oki()
    oki(0x81)         # selection alone must not start a voice
    oki(0x11)         # V1 long
    oki(0x8b,0x12)    # V1 busy, different phrase
    oki(0x8b,0x23)    # V2 short
    wait_oki()
    oki(0x81,0x24)    # V2 long after natural end
    oki(0x81,0x45)    # V3 long
    oki(0x81,0x86)    # V4 long, bit 7 belongs to voice mask
    oki(0x28)         # stop V1 and V3
    oki(0x8b,0x11)    # restart V1 short
    oki(0x10,0x40)    # stop V2 then V4
    wait_oki()
    oki(0x81,0x11,0x08,0x81,0x11)  # immediate same-slot restart
    oki(0x78)
    # A busy re-request after ~108 ms must not rewind a ~135 ms phrase.
    oki(0x81,0x11)
    for _ in range(3):
        wait_oki()
    oki(0x81,0x11)
    for _ in range(2):
        wait_oki()
    program.append(0x76)
    audio.write_bytes(program.ljust(audio.stat().st_size,b'\0'))
    log.write_text(run())
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    reads = [e['value']&15 for e in json.loads(trace.read_bytes())['bus']
             if e['port']=='oki' and e['access']=='R']
    assert reads==[0,0,1,1,3,1,3,7,15,10,11,1,0,1,0, 1,1,1,1,1,0,0], reads
    result = subprocess.run(['node',scripts/'compare_cps1_oki_bus.mjs',trace,bank],
                            capture_output=True,text=True)
    assert result.returncode==0, result.stdout or result.stderr
    report = json.loads(result.stdout)
    assert report==dict(starts=11,stops=5,busyRequests=2,reads=22,mismatches=0,firstMismatch=None), report
    print('Synthetic MSM6295 matched 22 busy masks across 11 starts and 5 stops')

    # Tenth fixture. Distinct, low-level triangular waves made from ADPCM
    # nibbles with a constant step index. No FM or other sound sources.
    sample[0x400:0x600] = (b'\x33'*8+b'\xbb'*8)*32
    sample[0x800:0x840] = (b'\x33'*4+b'\xbb'*4)*8
    bank.write_bytes(sample)
    (folder/machine.find("rom[@region='oki'][@offset='0']").attrib['name']).write_bytes(sample[:0x20000])
    program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb 3e01 3206f0')
    for attenuation in range(16):
        oki(0x81,0x10|attenuation)
        wait_oki()
        oki(0x08)
        program.extend(bytes.fromhex('01 c409 0b 78 b1 20 fb'))
    for effect in [(),(0x8b,0x10),(0x8b,0x20),(0x08,0x8b,0x10)]:
        oki(0x81,0x10)
        wait_oki()
        oki(*effect)
        wait_oki()
        oki(0x78)
        program.extend(bytes.fromhex('01 c409 0b 78 b1 20 fb'))
    program.append(0x76)

    def capture_audio(image, filename, **probes):
        audio.write_bytes(image.ljust(audio.stat().st_size,b'\0'))
        wav = Path(tmp)/filename
        log.write_text(run('-wavwrite',str(wav),'-samplerate','44100',**probes))
        trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
        with wave.open(str(wav)) as recording:
            assert (recording.getframerate(),recording.getnchannels(),recording.getsampwidth())==(44100,1,2)
            frames = recording.getnframes()
            reference = struct.unpack(f'<{frames}h',recording.readframes(frames))
        raw = subprocess.check_output(['node','--input-type=module','-e',"""
            import {readFileSync} from 'node:fs';
            import {compareOkiBus} from './scripts/compare_cps1_oki_bus.mjs';
            const report=compareOkiBus(JSON.parse(readFileSync(process.argv[1])),readFileSync(process.argv[2]),
              undefined, block=>process.stdout.write(Buffer.from(block.buffer,block.byteOffset,block.byteLength)));
            if(report.mismatches) throw Error(JSON.stringify(report.firstMismatch));
        """,trace,bank],cwd=scripts.parent)
        replay = struct.unpack(f'={len(raw)//4}f',raw)
        return reference,replay

    reference,replay = capture_audio(program,'output.wav')
    writes = [e for e in json.loads(trace.read_bytes())['bus'] if e['port']=='oki' and e['access']=='W']
    starts = [writes[i+1]['sample'] for i,e in enumerate(writes) if e['value']==0x81]
    assert len(starts)==20
    def rms(x):
        return math.sqrt(sum(v*v for v in x)/len(x))

    def measure(pcm):
        levels = [rms(pcm[t+200:t+1400]) for t in starts[:16]]
        assert levels[0]>0 and levels[9:]==[0]*7, levels
        relative = [level/levels[0] for level in levels]
        assert all(a>b for a,b in zip(relative[:8],relative[1:9])), relative
        # Four trials: background alone, busy request, overlay, replacement.
        during,after = [[rms(pcm[t+n:t+n+500])/levels[0] for t in starts[16:]]
                        for n in (1700,2500)]
        assert abs(during[1]-during[0])<0.03 and during[2]>during[0]*1.25, during
        assert 0.35<during[3]<0.65, during
        assert all(abs(x-1)<0.08 for x in after[:3]) and after[3]==0, after
        return relative,during,after

    def correlation(t,lag):
        a,b = reference[t+lag:t+lag+500],replay[t:t+500]
        assert len(a)==len(b)==500
        x,y = sum(a)/len(a),sum(b)/len(b)
        cross = sum((v-x)*(w-y) for v,w in zip(a,b,strict=True))
        return cross/math.sqrt(sum((v-x)**2 for v in a)*sum((w-y)**2 for w in b))

    # One alignment from the first burst only. Never re-align individual notes.
    lag = max(range(-25,26),key=lambda n:correlation(starts[0]+200,n))
    windows = [t+200 for t in starts[:9]]+[t+1700 for t in starts[16:]]
    correlations = [correlation(t,lag) for t in windows]
    assert min(correlations)>0.85, correlations
    measurements = [measure(pcm) for pcm in (reference,replay)]
    for label,values in zip(('MAME','Tetorica'),measurements):
        for key,row in zip(('attenuation','during','after'),values):
            print(label,key,[round(x,4) for x in row])
    errors = [max(abs(a-b) for a,b in zip(left,right)) for left,right in zip(*measurements)]
    assert errors[0]<0.01 and max(errors[1:])<0.08, errors
    print('MSM6295 PCM lag',lag,'frames, min correlation',round(min(correlations),5))

    # Eleventh fixture. Fixed 1 MHz clock, switch pin 7 mid-phrase.
    # Read two different bytes at the same Z80 address while OKI is busy.
    program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb')
    trials = [(1,1),(0,0),(1,0),(0,1)]
    def write_port(port,value):
        program.extend([0x3e,value,0x32,port,0xf0])
    bank_operands = []
    def check_bank(value):
        bank_operands.append(len(program)+1)
        write_port(4,value)
        program.extend(bytes.fromhex('3a0080 3200d0'))
    for before,after in trials:
        write_port(6,before)
        oki(0x81,0x10)
        for poll in range(50):
            if poll==5:
                check_bank(0)
            if poll==10:
                check_bank(1)
            if poll==16:
                write_port(6,after)
            if poll==25:
                check_bank(0)
            program.extend(bytes.fromhex('01 f401 0b 78 b1 20 fb'))
            oki()
    assert len(program)<0x8000
    program.append(0x76)
    program = program.ljust(0xc001,b'\0')
    program[0x8000],program[0xc000] = 0x5a,0xa5
    reference,replay = capture_audio(program,'pin7.wav',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D000')
    bus = json.loads(trace.read_bytes())['bus']
    assert [e['value'] for e in bus if e['port']=='workRam']==[0x5a,0xa5,0x5a]*4
    starts = [e['sample'] for e in bus if e['port']=='oki' and e['access']=='W' and e['value']==16]
    switches = [e['sample'] for e in bus if e['port']=='okiPin7'][1::2]
    reads = [e for e in bus if e['port']=='oki' and e['access']=='R']
    def frequency(pcm,begin,end):
        # Estimate period across complete rising-edge intervals only.
        segment = pcm[begin:end]
        midpoint = (min(segment)+max(segment))/2
        crossings = [j+(midpoint-a)/(b-a) for j,(a,b) in enumerate(zip(segment,segment[1:]))
                     if a<=midpoint<b]
        assert len(crossings)>=7
        return 44100*(len(crossings)-1)/(crossings[-1]-crossings[0])

    assert len(reads)==204
    for i,((before,after),start,switch) in enumerate(zip(trials,starts,switches,strict=True)):
        window = reads[i*51:(i+1)*51]
        idle = next(j for j,e in enumerate(window) if not e['value']&1)
        assert idle>25 and all(not e['value']&1 for e in window[idle:])
        bounds = [(e['sample']-start)/44.1 for e in window[idle-1:idle+1]]
        switch_ms = (switch-start)/44.1
        prior,following = [132 if pin else 165 for pin in (before,after)]
        end_ms = switch_ms+(1024-switch_ms*1000/prior)*following/1000
        assert bounds[0]<end_ms<bounds[1], (end_ms,bounds)
        rates = []
        for pcm in (reference,replay):
            hz = [frequency(pcm,start+180,switch-180),frequency(pcm,switch+180,start+5500)]
            assert all(abs(f*32*d/1000000-1)<0.01 for f,d in zip(hz,[prior,following])),hz
            rates.append([round(f,2) for f in hz])
        print('Pin 7',before,after,'end ms',[round(x,2) for x in bounds],'MAME/Tetorica Hz',rates)

    # Control: same Z80 timing, but every program bank selection is bank zero.
    control = program.copy()
    for operand in bank_operands:
        control[operand] = 0
    fixed_wav,fixed_replay = capture_audio(control,'fixed-bank.wav',CPS1_RAM_FIRST='D000',CPS1_RAM_LAST='D000')
    fixed_bus = json.loads(trace.read_bytes())['bus']
    assert [e['value'] for e in fixed_bus if e['port']=='workRam']==[0x5a]*12
    assert fixed_wav==reference and fixed_replay==replay
    print('Program bank 0/1/0 vs fixed 0 matched each renderer sample for sample')

    # Twelfth fixture: sweep a four-nibble phrase across the OKI stream phase.
    # Independent of any game program or instrument data.
    sample[8:14] = bytes.fromhex('000400 000401')
    bank.write_bytes(sample)
    (folder/machine.find("rom[@region='oki'][@offset='0']").attrib['name']).write_bytes(sample[:0x20000])
    program = bytearray.fromhex('f3 01 0000 0b 78 b1 20 fb 3e01 3206f0')
    for i in range(32):
        program.extend(bytes(i))
        oki(0x81,0x10)
        program.extend(bytes.fromhex('3a02f0')*200)
    program.append(0x76)
    assert len(program)<0x8000
    audio.write_bytes(program.ljust(audio.stat().st_size,b'\0'))
    log.write_text(run())
    trace.write_bytes(subprocess.check_output(['node',scripts/'trace_cps1_mame.mjs',log]))
    result = subprocess.run(['node',scripts/'compare_cps1_oki_bus.mjs',trace,bank,'1','--clocks'],
                            capture_output=True,text=True)
    reports = json.loads(result.stdout)
    print('Short phrase status differences', {k:r['mismatches'] for k,r in reports.items()})
    exact = reports['mame']
    assert exact['starts']==32 and exact['reads']==32*201 and not exact['busyRequests']
    assert result.returncode==0, exact
