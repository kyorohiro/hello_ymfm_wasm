# SPDX-License-Identifier: BSD-3-Clause
"""Run two private audio-only experiments. No ROMs or raw traces are saved."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

scripts = Path(__file__).resolve().parent
probe = (scripts / 'capture_cps1_bus.lua').read_text() + """
local frames = 0
emu.register_frame_done(function()
    frames = frames + 1
    if frames == 30 then
        print("SEND")
        scoretap = space:install_read_tap(0x1f00,0x7fff,"score",function(a,d)
            local t = machine.time
            print(string.format("FETCH %04X %04X %04X %d %018d",
                cpu.state["PC"].value,a,cpu.state["IX"].value,t.seconds,t.attoseconds))
        end)
        machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,tonumber(os.getenv("SONG")))
    end
end)
"""


def check_levels(log, batch):
    levels = [[] for _ in range(8)]
    register = None
    windows = batch.get('windows', {})
    observed = {}
    current = None
    for line in log.splitlines():
        if windows and line.startswith('FETCH 0B36 '):
            addr = str(int(line.split()[2], 16))
            current = observed.setdefault(addr, []) if addr in windows else None
        if not line.startswith('CPS1BUS '):
            continue
        _, _, _, _, access, port, raw = line.split()
        if access != 'W':
            continue
        if port == 'F000':
            register = int(raw, 16)
        elif port == 'F001' and register is not None and 96 <= register < 128:
            levels[register & 7].append(int(raw, 16))
        if port == 'F001' and current is not None and register not in (16,17,18,20):
            current.append([register, int(raw,16)])
    for addr, target in windows.items():
        if observed.get(addr) != target:
            raise ValueError(f"Unexpected PAN or INSTR writes at {addr}")
    for ch, expected in enumerate(batch['expected']):
        # Driver silences the four slots before the first attack.
        actual = levels[ch]
        if actual != [127]*4 + expected + ([127]*4 if batch.get('endSilence') else []):
            raise ValueError(f"TL mismatch in batch {batch['start']} channel {ch+1} ({len(actual)} writes)")
    print('Matched TL set', batch['start'], sum(map(len,batch['expected'])))


def sample_image(lengths):
    image = bytearray(0x40000)
    for phrase, size in enumerate(lengths,1):
        start = phrase * 0x1000
        image[phrase*8:phrase*8+6] = start.to_bytes(3,'big') + (start+size-1).to_bytes(3,'big')
        image[start:start+size] = bytes([0x19])*size
    return image


# Read the status in the write tap and at the next opcode fetch. The
# observer's reads do not represent instructions executed by the driver.
status_taps = """
local pending = nil
table.insert(cps1_bus_taps, space:install_write_tap(0xf002,0xf002,"oki_probe",function(a,d)
    local pc = cpu.state["PC"].value
    if pc >= 0x5cc then
        assert(not pending)
        pending = pc
        print("BEFORE " .. space:read_u8(0xf002))
    end
end))
table.insert(cps1_bus_taps, space:install_read_tap(0x05cc,0x08ff,"oki_after",function(a,d)
    if a == pending then
        pending = nil
        print("AFTER " .. space:read_u8(0xf002))
    end
end))
"""


def run(root, game, command, batch=None):
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / game
        folder.mkdir()
        xml = subprocess.check_output(['mame', game, '-listxml'], cwd=tmp)
        machine = ET.fromstring(xml).find(f"./machine[@name='{game}']")
        for rom in machine.findall('rom'):
            path = folder / rom.get('name')
            region = rom.get('region')
            if region in ('audiocpu', 'oki'):
                source = root / game / path.name
                if hashlib.sha1(source.read_bytes()).hexdigest() != rom.get('sha1'):
                    raise ValueError(f'MAME SHA-1 mismatch for {source}')
                if region == 'audiocpu':
                    program = source
                if region == 'oki' and batch and 'lengths' in batch:
                    image = sample_image(batch['lengths'])
                    start = int(rom.get('offset'),16)
                    path.write_bytes(image[start:start+int(rom.get('size'))])
                    continue
                path.symlink_to(source)
                continue
            # SP, reset vector and BRA.S self. The two boards load 68k words differently.
            data = bytearray(int(rom.get('size')))
            offset = rom.get('offset')
            if region == 'maincpu' and offset in ('0','1'):
                if game == '1941':
                    data[:5] = bytes.fromhex('00ff ff00 0000 0008 60fe')[int(offset)::2]
                else:
                    data[:10] = bytes.fromhex('ff00 00ff 0000 0800 fe60')
            path.write_bytes(data)
        script = probe
        if batch:
            edits = ['local rom=machine.memory.regions[":audiocpu"]']
            edits.extend(f'rom:write_u8({int(k)},{int(v)})' for k,v in batch['patch'].items())
            if batch.get('bankProbe'):
                edits.append("""table.insert(cps1_bus_taps,space:install_read_tap(0x8000,0xbfff,
                    "window",function(a,d) record("R",a,d) end))""")
            if batch.get('boundaryProbe'):
                edits.append("""table.insert(cps1_bus_taps,space:install_read_tap(0xd440,0xd440,
                    "slot_read",function(a,d) record("R",a,d) end))
                    table.insert(cps1_bus_taps,space:install_write_tap(0xd038,0xd038,
                    "fade_clear",function(a,d) record("W",a,d) end))""")
            if batch.get('dispatch200'):
                edits.append("""table.insert(cps1_bus_taps,space:install_read_tap(0x0891,0x0b1b,
                    "dispatch200",function(a,d)
                        if a==0x0891 or a==0x0892 or (a>=0x08c3 and a<=0x08c5) or a==0x0b1b then print(string.format("ENTRY %04X",a)) end
                    end))""")
            if batch.get('dispatch425'):
                edits.append("""table.insert(cps1_bus_taps,space:install_read_tap(0x0d1b,0x0f91,
                    "dispatch425",function(a,d)
                        if a==0x0d1b or a==0x0d1c or (a>=0x0d4d and a<=0x0d51)
                            or a==0x0f5b or a==0x0f5c or (a>=0x0f8d and a<=0x0f91) then
                            print(string.format("ENTRY %04X",a))
                        end
                    end))
                    table.insert(cps1_bus_taps,space:install_write_tap(0xd314,0xd314,
                    "bias425",function(a,d)
                        if cpu.state["PC"].value==0xf21 then print("BIAS "..d) end
                    end))""")
            if batch.get('observe'):
                edits.append(status_taps)
            if batch.get('loopPhase425'):
                edits.append("""table.insert(cps1_bus_taps,space:install_write_tap(0xd000,0xd000,
                    "scan_counter",function(a,d) record("W",a,d) end))
                    table.insert(cps1_bus_taps,space:install_write_tap(0xd040,0xd047,
                    "scan_updates",function(a,d) record("W",a,d) end))
                    table.insert(cps1_bus_taps,space:install_read_tap(0xd038,0xd038,
                    "fade_active",function(a,d) record("R",a,d) end))""")
            if batch.get('stopProbe'):
                edits.append("""table.insert(cps1_bus_taps,space:install_read_tap(0xd022,0xd022,
                    "oki_cache",function(a,d) record("R",a,d) end))""")
            script = probe.replace('print("SEND")', '\n'.join(edits)+'\nprint("SEND")')
        env = {k:v for k,v in os.environ.items() if not k.startswith('CPS1_')}
        if batch and batch.get('fade425'):
            events = batch['fade425']
            schedule = ''.join(f"""if frames == {frame} then
                local bus=machine.devices[":maincpu"].spaces["program"]
                bus:write_u16(0x800188,{speed})
                bus:write_u16(0x800180,{command425})
            end
            """ for frame,command425,speed in events)
            script = script.replace('if frames == 30 then',schedule+'if frames == 30 then')
            env.update(CPS1_RAM_FIRST='D006', CPS1_RAM_LAST='D050')
        if batch and batch.get('sampleStatus'):
            last_frame = 160 if batch.get('tailStop') else 95
            script = script.replace('frames = frames + 1', f'''frames = frames + 1
    if frames >= 31 and frames <= {last_frame} then
        print("OKISTATUS "..frames.." "..space:read_u8(0xf002))
    end''')
        if batch and batch.get('stopPoll'):
            poll_command = batch.get('pollCommand',0xf2)
            before_read = batch.get('beforeRead',False)
            sites = ['0x06f6']
            if before_read:
                sites.append('0x06e1')
                if batch.get('thirdCommand'):
                    sites.append('0x06fb')
            window = batch.get('window')
            condition = ' or '.join('pc == '+site for site in sites)
            if window=='21':
                condition='pc == 0x06f6 or (pc == 0x06e1 and retries == 0)'
            elif window=='12':
                condition='pc == 0x06f6 or (pc == 0x06fb and retries == 2)'
            requests = {batch.get('stopIndex',0)+1:poll_command}
            if 'secondCommand' in batch:
                requests[batch['secondIndex']+1]=batch['secondCommand']
            if 'thirdCommand' in batch:
                requests[3]=batch['thirdCommand']
            schedule = ','.join(f'[{i}]={command}' for i,command in requests.items())
            script = script.replace('print("SEND")', f"""
    local polls, retries = 0, 0
    local requests = {{{schedule}}}
    table.insert(cps1_bus_taps, space:install_read_tap(0xf002,0xf002,"stop_scan",function(a,d)
        if cpu.state["PC"].value == 0x05d9 then polls = polls + 1 end
    end))
    table.insert(cps1_bus_taps, space:install_write_tap(0xf002,0xf002,"stop_retry",function(a,d)
        local pc = cpu.state["PC"].value
        if polls == {batch['stopPoll']} and ({condition}) then
            retries = retries + 1
            local request = requests[retries]
            if not request then return end
            record("SEND",0x800180,request)
            machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,request)
        end
    end))
    print("SEND")""")
        if batch and batch.get('stopDuringRetry'):
            # After the frame-38 interruption the next trigger is the loop return.
            phase = batch['stopDuringRetry']
            arm = '06fb' if phase in ('complete','preLatch','postLatch') else '06e1'
            ports = {'preLatch':'0xf001,0xf001', 'postLatch':'0xd001,0xd001'}.get(phase,'0xd000,0xd03f')
            condition = 'and d == 0x15' if phase=='preLatch' else ''
            target = {'preLatch':'06a6','postLatch':'0066','complete':'0165','first': '0139', 'middle': '0179', 'last': '019b'}[phase]
            script = script.replace('print("SEND")', f'''
    local starts, fired = 0, false
    table.insert(cps1_bus_taps, space:install_write_tap(0xf002,0xf002,"arm_stop",function(a,d)
        if frames >= 42 and cpu.state["PC"].value == 0x{arm} then starts = starts + 1 end
    end))
    table.insert(cps1_bus_taps, space:install_write_tap({ports},"retry_stop",function(a,d)
        if starts == {1+batch.get('stopIndex',0)} and not fired and cpu.state["PC"].value == 0x{target} {condition} then
            fired = true
            record("SEND",0x800180,0xf2)
            machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0xf2)
        end
    end))
    print("SEND")''')
        elif batch and batch.get('stopAtMarker'):
            pc, addr = ('00e3','d01c') if game == '1941' else ('00ca','d047')
            script = script.replace('print("SEND")', f'''
    local update = -1
    table.insert(cps1_bus_taps, space:install_write_tap(0x{addr},0x{addr},"stop_boundary",function(a,d)
        if cpu.state["PC"].value == 0x{pc} then
            update = update + 1
            if update == 14 then
                machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0xf2)
            end
        end
    end))
    print("SEND")''')
        elif batch and batch.get('tailStop'):
            stop_frame = batch.get('stopFrame',130)
            script = script.replace('if frames == 30 then', f"""
    if frames == {stop_frame} then machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0xf2) end
    if frames == 30 then""")
        if batch and batch.get('tieEffect'):
            indices = range(batch.get('effectCount',1))
            if batch.get('loadStop'):
                indices = [i if i < 2 else i+2 for i in indices]
            events = [(35+i,37+i) for i in indices]
            if batch.get('interruptEffect'):
                events.append((38,39))
            for frame, command_id in events:
                script = script.replace('if frames == 30 then', f'''
    if frames == {frame} then machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,{command_id}) end
    if frames == 30 then''')
        if batch and batch.get('okiControls'):
            env.update(CPS1_RAM_FIRST='D000', CPS1_RAM_LAST='D4BF')
        if batch and batch.get('fmTrace'):
            marker = 'D01C' if game == '1941' else 'D047'
            env.update(CPS1_RAM_FIRST=marker, CPS1_RAM_LAST=marker)
        if batch and batch.get('dispatch200'):
            env.update(CPS1_RAM_FIRST='D01C', CPS1_RAM_LAST='D01C')
        if batch and batch.get('name','').startswith('gates'):
            env.update(CPS1_VECTOR='0038', CPS1_RAM_FIRST='D000' if batch.get('tempoWrites') else 'D280', CPS1_RAM_LAST='D3FF')
        if batch and batch.get('sends'):
            schedule = '\n'.join(f'if frames == {frame} then '
                                 f'machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,{cmd}) end'
                                 for frame,cmd in batch['sends'].items() if frame != 30)
            script = script.replace('if frames == 30 then',schedule+'\nif frames == 102 then print("DONE") end\nif frames == 30 then')
            if batch.get('songProbe'):
                script = script.replace('print("SEND")','''table.insert(cps1_bus_taps,
                    space:install_write_tap(0xd050,0xd050,"owner",function(a,d) record("W",a,d) end))
                print("SEND")''')
            if batch.get('endProbe'):
                script = script.replace('print("SEND")','''table.insert(cps1_bus_taps,
                    space:install_read_tap(0xd050,0xd050,"owner_read",function(a,d) record("R",a,d) end))
                print("SEND")''')
            env.update(CPS1_RAM_FIRST='D440', CPS1_RAM_LAST='D47F')
        elif batch and batch.get('resumeLoop'):
            if 'challenger' in batch:
                script = script.replace('if frames == 30 then', '''
    if frames == 41 then machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0x27) end
    if frames == 30 then''')
            script = script.replace('if frames == 30 then', '''
    if frames == 35 then machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0x25) end
    if frames == 38 then machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0x26) end
    if frames == 30 then''')
        elif batch and (batch.get('effect') or batch.get('takeover')):
            frame = 35 if batch.get('takeover') else batch['effect'][1]
            script = script.replace('if frames == 30 then', f"""
    if frames == {frame} then
        machine.devices[":maincpu"].spaces["program"]:write_u16(0x800180,0x25)
    end
    if frames == 30 then""")
            env.update(CPS1_RAM_FIRST='D047', CPS1_RAM_LAST='D050')
        elif batch and batch.get('name','').startswith('bus-'):
            env.update(CPS1_RAM_FIRST='D000', CPS1_RAM_LAST='D049')
        if batch and 'songFrame' in batch:
            script = script.replace('if frames == 30 then',f"if frames == {batch['songFrame']} then")
        (Path(tmp) / 'probe.lua').write_text(script)
        seconds = 6 if batch and batch.get('fade425') else 4
        if batch and batch.get('benchSeconds'):
            seconds = batch['benchSeconds']
        for song in ([command] if batch else [0, command]):
            result = subprocess.run(['mame', game, '-noreadconfig','-rompath',tmp,'-bench',str(seconds),
                                     '-autoboot_delay','0','-autoboot_script','probe.lua'],
                                    cwd=tmp, env={**env,'SDL_VIDEO_DRIVER':'dummy','SONG':str(song)},
                                    capture_output=True, text=True, timeout=45)
            if result.returncode or 'SEND\n' not in result.stdout:
                raise RuntimeError(result.stderr[-500:] + result.stdout[-300:])
            if batch:
                if batch.get('dispatch200') or batch.get('dispatch425') or batch.get('fade425') or batch.get('fmTrace') or batch.get('okiControls'):
                    return result.stdout.partition('SEND\n')[2]
                if batch.get('name','').startswith('bus-'):
                    if 'lengths' in batch:
                        return check_busy(result.stdout.partition('SEND\n')[2],batch)
                    check_bus(result.stdout.partition('SEND\n')[2],batch)
                    return
                if batch.get('name','').startswith('gates'):
                    check_gates(result.stdout.partition('SEND\n')[2],batch)
                    return
                if 'name' in batch:
                    check_pitch(result.stdout.partition('SEND\n')[2], batch)
                    return
                check_levels(result.stdout.partition('SEND\n')[2], batch)
                return
            subprocess.run(['node', scripts / 'compare_cps1_hoot.mjs', game, program, str(song)],
                           input=result.stdout.partition('SEND\n')[2], text=True, check=True)


def check_busy(log, batch):
    early = batch['early']
    marker = ('00E3','D01C') if early else ('00CA','D047')
    update = 1 if batch.get('sends') else -1
    before = pending = last_read = None
    writes, observations = [], []
    ownership = []
    register = None
    for line in log.splitlines():
        if line == 'DONE':
            break
        if line.startswith('BEFORE '):
            before = (int(line.split()[1]) & 15,last_read)
        elif line.startswith('AFTER ') and pending:
            observations.append((*pending[:3],pending[3][0],int(line.split()[1]) & 15,pending[3][1],last_read))
            pending = None
        elif line.startswith('CPS1BUS '):
            _, sec, frac, pc, kind, port, raw = line.split()
            if batch.get('endProbe') and port=='D050' and kind=='R' and pc in ('0452','0453','04CA'):
                ownership.append(('read',pc,int(raw,16)))
            if port == 'F002' and kind == 'R':
                last_read = int(sec)*10**18 + int(frac)
            if kind != 'W':
                continue
            if batch.get('songProbe'):
                if port == 'F000':
                    register = int(raw,16)
                elif port == 'F001' and register == 8 and int(raw,16)&0x78:
                    ownership.append(('key',pc,int(raw,16)&7))
            if (pc,port) == marker:
                update += 1
                if update > batch['end']:
                    break
            if batch.get('sends') and 'D440' <= port <= 'D47F':
                ownership.append((int(port,16),int(raw,16)))
            if port == 'D050' and update >= 1:
                ownership.append((update,pc,int(raw,16)))
            if port == 'F002' and update >= batch.get('firstUpdate',1):
                value = int(raw,16)
                writes.append((update,pc,value,sec,frac))
                if batch['observe']:
                    if before is None or pending:
                        raise ValueError('Missing before/after status read')
                    pending = (update,pc,value,before)
                    before = None
    if batch['observe'] and len(observations) != len(writes):
        raise ValueError('Incomplete status capture')
    if batch.get('effect') or batch.get('sends'):
        return writes, observations, ownership
    if batch.get('stopProbe'):
        return writes, observations, stop_trace(log,batch)
    return writes, observations


def verify_busy(batch, observations):
    early = batch['early']
    starts = [u for u,r,v in batch['expected'] if r == 0xf002 and v == 0x81]
    if not early:
        starts = starts[::2]
    counts = dict(stop_idle=0,stop_busy=0,retry_idle=0,retry_busy=0)
    expected = []
    for start in starts:
        for voice in range(4):
            mask = 1 << voice
            if early:
                expected.append((start-1,'088C',mask*8))
            else:
                # These coarse lengths have no ends between poll and command.
                # Use --oki-stop to test that interval against the saved status.
                first = next(row for row in observations if row[0]==start and
                             (row[1:3]==('06BD',mask*8) or row[1:3]==('06DB',0x81+voice)))
                if first[3] & mask:
                    expected.append((start,'06BD',mask*8))
                expected.extend([(start,'06DB',0x81+voice),(start,'06E1',mask*16),
                                 (start,'06F6',0x81+voice),(start,'06FB',mask*16)])
        if early:
            for voice in range(4):
                expected.extend([(start,'07F7',0x81+voice),(start,'0800',16<<voice)])
    if [row[:3] for row in observations] != expected:
        raise ValueError(f"Unexpected OKI sequence in {batch['name']}: {observations}")
    for update,pc,value,before,after,_,_ in observations:
        if pc in ('088C','06BD'):
            mask = value >> 3
            counts['stop_busy' if before & mask else 'stop_idle'] += 1
            if after & mask:
                raise ValueError('Stop left target active')
        elif pc in ('0800','06E1','06FB'):
            mask = value >> 4
            if pc == '06FB':
                counts['retry_busy' if before & mask else 'retry_idle'] += 1
            elif before & mask:
                raise ValueError('First start targeted a busy slot')
            if not after & mask:
                raise ValueError('Target idle after start')
    return counts


def replay_busy(lengths, writes, observations):
    bus = []
    gaps = []
    for index,(write,observation) in enumerate(zip(writes,observations,strict=True)):
        _,pc,value,sec,frac = write
        _,_,_,before,after,pre,post = observation
        at = int(sec)*10**18 + int(frac)
        if pc == '06E1':
            first = at
        elif pc == '06FB':
            gaps.append((at-first)/10**12)
        if pc in ('088C','06BD','05CC'):
            bit = value >> 3
        elif pc in ('07F7','06DB','06F6'):
            # The trigger byte selects the voice independently of the phrase ID.
            if index+1 >= len(writes) or writes[index+1][1] not in ('0800','06E1','06FB'):
                raise ValueError('Missing trigger after OKI phrase select')
            bit = writes[index+1][2] >> 4
        else:
            bit = value >> 4
        if not pre <= at <= post:
            raise ValueError('Status reads do not bracket the command')
        for access,data,time in [('R',before,pre),('W',value,at),('R',after,post)]:
            sample = (time*44100+5*10**17)//10**18
            event = dict(id=len(bus),sample=sample,z80Pc=pc,port='oki',access=access,value=data,attoseconds=str(time))
            if bit in (1,2,4,8):
                event['targetBit'] = bit
            elif pc != '05CC' or not 1 <= bit <= 15:
                raise ValueError('Unexpected target mask')
            bus.append(event)
    with tempfile.TemporaryDirectory() as tmp:
        trace,bank = Path(tmp)/'trace.json',Path(tmp)/'bank.rom'
        trace.write_text(json.dumps(dict(timebaseHz=44100,bus=bus)))
        bank.write_bytes(sample_image(lengths))
        differences = []
        for pin in (0,1):
            result = subprocess.run(['node',scripts/'compare_cps1_oki_bus.mjs',trace,bank,str(pin),*(['--clocks'] if pin else [])],
                                    stdout=subprocess.PIPE,text=True)
            reports = json.loads(result.stdout)
            report = reports['renderer'] if pin else reports
            if pin:
                clocks = {key:value['mismatches'] for key,value in reports.items()}
                if clocks['mame']:
                    raise ValueError(f"Fixed clock mismatch: {reports['mame']}")
            if report['targetReads'] != sum(e['access']=='R' and 'targetBit' in e for e in bus):
                raise ValueError(f'Target mismatch at pin {pin}: {report}')
            differences.append((report['targetMismatches'],report['mismatches']))
    return differences, clocks, ([round(min(gaps),2),round(max(gaps),2)] if gaps else [])


def stop_trace(log, batch):
    """Match driver status polls and RAM reads separately from observer reads."""
    update = -1
    poll = stored = None
    decisions = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, kind, port, raw = line.split()
        if (pc,kind,port) == ('00CA','W','D047'):
            update += 1
            if update > batch['end']:
                break
        time = int(sec)*10**18 + int(frac)
        if (pc,kind,port) == ('05D9','R','F002'):
            poll = (time,int(raw,16))
            stored = None
        elif (pc,kind,port) == ('05DD','W','D022'):
            stored = int(raw,16)
        elif (pc,kind,port) == ('06B4','R','D022') and update >= batch.get('firstUpdate',1):
            if poll is None or poll[1] != stored or stored != int(raw,16):
                raise ValueError(f'Unexpected status cache at update {update}: {poll}, {stored}, {raw}')
            decisions.append((update,*poll,time))
    return decisions


def verify_stops(batch, writes, observations, decisions):
    starts = [u for u,r,v in batch['expected'] if r == 0xf002 and v == 0x81][::2]
    if [row[0] for row in decisions] != [u for u in starts for _ in range(4)]:
        raise ValueError(f'Missing status decision: {decisions}')
    counts = dict(idle=0,expired=0,busy=0)
    cursor = 0
    lengths = []
    delays = []
    for i,(update,poll,status,decision) in enumerate(decisions):
        voice = i % 4
        bit = 1 << voice
        stop = bool(status & bit)
        commands = ([('06BD',bit*8)] if stop else []) + [
            ('06DB',0x81+voice),('06E1',bit*16),('06F6',0x81+voice),('06FB',bit*16)]
        block = observations[cursor:cursor+len(commands)]
        if [row[:3] for row in block] != [(update,*pair) for pair in commands]:
            raise ValueError(f'Unexpected stop or start at update {update}, voice {voice+1}')
        if not poll <= decision <= block[0][5]:
            raise ValueError('Status decision outside polling interval')
        if block[0][3] & bit and not stop:
            raise ValueError('Unexpected busy target after idle poll')
        # The last four commands are always the first and retry pairs.
        trigger, retry = block[-3], block[-1]
        if trigger[3] & bit or not trigger[4] & bit or not retry[3] & bit:
            raise ValueError('Unexpected first start or retry status')
        if i >= 4:
            counts['busy' if block[0][3] & bit else 'expired' if stop else 'idle'] += 1
            delays.append(block[0][5]-poll)
        else:
            # Compute the two-nibbles-per-byte boundary for the second attack.
            _,_,_,sec,frac = writes[cursor+len(commands)-3]
            at = int(sec)*10**18 + int(frac)
            next_poll = decisions[i+4][1]
            lengths.append((next_poll*7575//10**18 - at*7575//10**18)//2)
        cursor += len(commands)
    if cursor != len(writes):
        raise ValueError('Extra command after retry')
    return lengths,counts,delays


def verify_alternating(batch, observations, decisions):
    if [[u,v] for u,_,v,*_ in observations] != batch['expected']:
        raise ValueError('Alternating score differs from the replay dispatcher')
    if len(decisions) != 12:
        raise ValueError('Expected 12 cached busy reads')
    cursor = stops = 0
    for i,(update,poll,status,decision) in enumerate(decisions):
        bit = 1 << (i % 2)
        stop = bool(status & bit)
        expected = ([('06BD',bit*8)] if stop else []) + [
            ('06DB',139),('06E1',bit*16),('06F6',139),('06FB',bit*16)]
        block = observations[cursor:cursor+len(expected)]
        if [(pc,v) for u,pc,v,*_ in block if u==update] != expected:
            raise ValueError(f'Wrong alternating command at hit {i+1}')
        if not poll <= decision <= block[0][5]:
            raise ValueError('Invalid poll ordering')
        other = 0 if i in (0,8) else 3^bit
        if status&15 != other | (bit if stop else 0) or block[-3][3:5] != (other,other|bit):
            raise ValueError('Unexpected overlap before or after trigger')
        stops += stop
        cursor += len(block)
    if cursor != len(observations):
        raise ValueError('Unexpected trailing command')
    return stops


def alternating_sweep(root, boundary=False):
    sizes = range(935,982) if boundary else (900,1024)
    for size in sizes:
        total = sum(size >= limit for limit in (940,968,970,968,970,968,969,968))
        batch = json.loads(subprocess.check_output(
            ['node',scripts/'cps1_bus_probe.mjs','--alternating425',str(size)]))
        writes,obs,decisions = run(root,'sf2ce',1,dict(batch,observe=True,stopProbe=True))
        control,_ = run(root,'sf2ce',1,dict(batch,observe=False))
        if writes != control or verify_alternating(batch,obs,decisions) != total:
            raise ValueError(f'Alternating capture mismatch for {size} bytes')
        print(size,'bytes:',len(writes),'writes,',total,'Stops')


def alternating_load_sweep(root):
    # Original two-slot rhythm. Add repeated FM attacks and a TEMPO
    # write on the fifth hit. Keep the same length on both OKI tracks.
    for tempo,change,sizes in ((64,0,(1440,1450)), (96,0,(955,960,969)),
                               (128,0,(715,725)), (96,128,(725,835))):
        for fm in (0,1,2,8):
            for size in sizes:
                batch = json.loads(subprocess.check_output([
                    'node',scripts/'cps1_bus_probe.mjs','--alternating425',
                    str(size),str(tempo),str(fm),str(change)]))
                writes,obs,decisions = run(root,'sf2ce',1,dict(batch,observe=True,stopProbe=True))
                print(tempo,change,fm,size,[u for u,pc,*_ in obs if pc=='06BD'],flush=True)
                verify_alternating(batch,obs,decisions)


def alternating_sparse_cases():
    for channels in ([1],[2],[8],[1,2],[1,8],[2,7],[3,8]):
        for length in (955,965):
            yield channels,192,length
    for channels in ([1,2],[1,8]):
        for gates in (64,128,255,[64,128],[128,192],[192,128]):
            for length in ((951,952) if channels==[1,2] else (959,960)):
                yield channels,gates,length


def alternating_sparse_sweep(root):
    for channels,gates,size in alternating_sparse_cases():
        batch = json.loads(subprocess.check_output([
            'node',scripts/'cps1_bus_probe.mjs','--alternating425',
            str(size),'96',json.dumps(channels),'0',json.dumps(gates)]))
        _,obs,decisions = run(root,'sf2ce',1,dict(batch,observe=True,stopProbe=True))
        print(channels,gates,size,[u for u,pc,*_ in obs if pc=='06BD'],flush=True)
        verify_alternating(batch,obs,decisions)


def alternating_independent_cases():
    # One two-bit mask per three ticks, low bit is FM1.
    for channels in ([1,2],[1,8]):
        for pattern in (
                '31203120213120312', '12121212121212121', '20202020000002020',
                '03030303333330303', '32103210000003210', '01230123012301230',
                '31011122200003123', '30320312102103123'):
            for length in (951,960,968):
                yield channels,list(map(int,pattern)),length


def alternating_independent_sweep(root):
    for channels,masks,size in alternating_independent_cases():
        batch = json.loads(subprocess.check_output([
            'node',scripts/'cps1_bus_probe.mjs','--alternating425',
            str(size),'96',json.dumps(channels),'0','192',json.dumps(masks)]))
        _,obs,decisions = run(root,'sf2ce',1,dict(batch,observe=True,stopProbe=True))
        print(channels,masks,size,[u for u,pc,*_ in obs if pc=='06BD'],flush=True)
        verify_alternating(batch,obs,decisions)


def alternating_offset_cases(staggered=False):
    for channels in ([1,2],[1,8]):
        for offset in (([2,4],[4,2]) if staggered else (2,4)):
            for pattern in ('33333333000003333','12121212121212121','31203120213120312','01230123012301230'):
                for length in (966,967,968):
                    yield channels,offset,list(map(int,pattern)),length


def verify_offset_clocks(batch,obs,decisions):
    # Z80 clocks relative to the first cached busy read, through the
    # first trigger of each pair (exclude the retry at $06FB).
    origin = decisions[0][1]
    def clocks(t):
        return round((t-origin)*3579545/10**18)
    triggers = [r[5] for r in obs if r[1]=='06E1']
    actual = [[clocks(poll),clocks(trigger)]
              for (_,poll,_,_),trigger in zip(decisions,triggers,strict=True)]
    if actual != batch['timing']:
        raise ValueError(f"Poll/trigger clock mismatch: {actual} vs {batch['timing']}")


def alternating_offset_sweep(root,staggered=False):
    for channels,offset,masks,size in alternating_offset_cases(staggered):
        batch = json.loads(subprocess.check_output([
            'node',scripts/'cps1_bus_probe.mjs','--alternating425',
            str(size),'96',json.dumps(channels),'0','192',json.dumps(masks),json.dumps(offset)]))
        _,obs,decisions = run(root,'sf2ce',1,dict(batch,observe=True,stopProbe=True))
        print(channels,offset,masks,size,[u for u,pc,*_ in obs if pc=='06BD'],flush=True)
        verify_alternating(batch,obs,decisions)
        verify_offset_clocks(batch,obs,decisions)


def stop_sweep(root,batches):
    for batch in batches:
        if batch['early']:
            continue
        totals = dict(idle=0,expired=0,busy=0)
        boundary = None
        for offsets in (None,[0]*4,[1]*4,[0,1,0,1],[1,0,1,0]):
            lengths = [2048]*4 if offsets is None else [a+b for a,b in zip(boundary,offsets)]
            case = dict(batch,lengths=lengths,observe=True,stopProbe=True)
            writes,observations,decisions = run(root,'sf2ce',1,case)
            control,_ = run(root,'sf2ce',1,dict(case,observe=False,stopProbe=False))
            if writes != control:
                raise ValueError('Observer changed command stream')
            measured,counts,delays = verify_stops(batch,writes,observations,decisions)
            # Supply only the saved poll to the actual preview dispatcher.
            # Do not feed the observed command bytes or stop decisions back.
            polls = {}
            for update, _, status, _ in decisions:
                if polls.setdefault(update, status) != status:
                    raise ValueError('Inconsistent status within a driver update')
            predicted = json.loads(subprocess.check_output(
                ['node', scripts / 'cps1_bus_probe.mjs', '--saved-status'],
                input=json.dumps(dict(name=batch['name'], polls=polls)), text=True))
            if predicted != [[u,v] for u,_,v,_,_ in writes]:
                raise ValueError(f"Driver slot replay differs at {batch['name']} {lengths}")
            if boundary is None:
                boundary = measured
            replay_busy(lengths,writes,observations)
            for key,count in counts.items():
                totals[key] += count
            print(batch['name'],lengths,counts,'reads',2*len(writes),'poll gap us',
                  round(min(delays)/10**12,2),round(max(delays)/10**12,2),flush=True)
        if not all(totals.values()):
            raise ValueError(f'Incomplete stop coverage: {totals}')


def verify_effect(batch, observations, ownership):
    voice, frame, priority, length = batch['effect']
    bit = 1 << voice
    # Short effects span one scheduled attack, long ones extend beyond the window.
    starts = [u for u,r,v in batch['expected'] if r == 0xf002 and v == 0x81][::2]
    if starts != [3,6,9]:
        raise ValueError('Unexpected BGM schedule')
    effect_update = 1 if frame == 32 else 4
    expected_mask = [(effect_update,'0375',bit)]
    if length == 200:
        # The short sample must release ownership between the two BGM attacks.
        release = ownership[-1][0] if ownership else -1
        if not effect_update+2 < release < effect_update+5:
            raise ValueError(f'Unexpected release update: {ownership}')
        expected_mask.append((release,'0D16',0))
    if ownership != expected_mask:
        raise ValueError(f"Unexpected effect mask: {batch['effect']} {ownership}")
    expected = []
    def attack(update,slot,phrase,stop):
        mask = 1 << slot
        if stop:
            expected.append((update,'06BD',mask*8))
        expected.extend([(update,'06DB',128+phrase),(update,'06E1',mask*16),
                         (update,'06F6',128+phrase),(update,'06FB',mask*16)])
    for update in sorted([*starts,effect_update]):
        if update == effect_update:
            attack(update,voice,5,frame == 35)
            continue
        for slot in range(4):
            if slot == voice and update > effect_update:
                if length == 2048 or update == (3 if frame == 32 else 6):
                    continue
                attack(update,slot,slot+1,frame == 32 and update == 9)
            else:
                attack(update,slot,slot+1,update != 3)
    actual = [row[:3] for row in observations]
    if actual != expected:
        raise ValueError(f"Unexpected OKI writes: {batch['effect']} {actual}")
    for _,pc,value,before,after,_,_ in observations:
        if pc == '06BD':
            mask = value >> 3
            if not before & mask or after & mask:
                raise ValueError('Expected a busy voice to stop')
        elif pc in ('06E1','06FB'):
            mask = value >> 4
            if bool(before & mask) != (pc == '06FB') or not after & mask:
                raise ValueError('Unexpected trigger or retry status')


def effect_sweep(root,batches):
    batch = next(b for b in batches if not b['early'] and b['name']=='bus-256-4')
    for voice in range(4):
        for frame in (32,35):
            for priority,length in ((1,200),(0,2048),(5,2048)):
                # Replace command $25 with an original one-shot record.
                patch = batch['patch'].copy()
                for i,value in enumerate((0x80,5,16<<voice,priority)):
                    patch[str(0x228a+i)] = value
                effect = (voice,frame,priority,length)
                case = dict(batch,patch=patch,lengths=[2048]*4+[length],effect=effect,observe=True)
                writes,observations,ownership = run(root,'sf2ce',1,case)
                control,_,_ = run(root,'sf2ce',1,dict(case,observe=False))
                if writes != control:
                    raise ValueError('Status taps changed command stream')
                verify_effect(case,observations,ownership)
                replay_busy(case['lengths'],writes,observations)
                print('OKI',voice+1,frame,priority,length,ownership,'writes',len(writes),flush=True)


def effect_sequence(records):
    # Send A/B/C two frames apart on each slot. Earlier loops remain active.
    patch, sends = {}, {}
    for voice in range(4):
        for offset,(kind,rank) in enumerate(records):
            index = voice*len(records)+offset
            command = 0x25 + index
            address = 0x228a + 4*index
            patch[0x1106+2*command] = address >> 8
            patch[0x1107+2*command] = address & 255
            for i,v in enumerate((kind,5+offset,16<<voice,rank)):
                patch[address+i] = v
            sends[30+18*voice+2*offset] = command
    return dict(name='bus-priority',early=False,patch=patch,sends=sends,
                lengths=[2]*4+[240,160,120],observe=True)


def check_retry425(log,expected,transitions=None,restarts=None):
    """Compare the Synth's musical paths, counting observed timer service separately."""
    actual, gaps, timers = [], [], []
    pending = previous = stopped = None
    starts = []
    interrupted = 0
    def interval(start,end):
        nonlocal interrupted
        services = len(timers)//3
        if timers != ['10','11','14']*services:
            raise ValueError('Unexpected timer service')
        gap = ((end-start)*3579545 + 5*10**17)//10**18
        interrupted += services
        return gap - 570*services

    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        if access != 'W':
            continue
        # A higher voice number on a later driver pass is not a transition.
        if port=='D047' and pc=='00CA':
            previous = None
        if (pending or previous or stopped) and port == 'F000' and data in ('10','11','14'):
            timers.append(data)
        if port != 'F002':
            continue
        time = int(sec)*10**18 + int(frac)
        if pc in ('06BD','06E1'):
            if pending:
                raise ValueError('Missing prior retry')
            stop = pc == '06BD'
            mask = int(data,16) >> (3 if stop else 4)
            if previous and mask > previous[1]:
                gaps.append([mask,interval(previous[0],time)])
            previous = None
            if stopped:
                if stop or mask != stopped[1]:
                    raise ValueError('Mismatched Stop and start')
                starts.append([mask,interval(stopped[0],time)])
                stopped = None
            if stop:
                stopped = time,mask
            else:
                pending = time,data
            timers.clear()
        elif pc == '06FB':
            if not pending or pending[1] != data:
                raise ValueError('Unpaired trigger')
            mask = int(data,16)>>4
            actual.append([mask,interval(pending[0],time)])
            pending = None
            previous = time,mask
            timers.clear()
    if stopped or (restarts is not None and starts != restarts):
        raise ValueError(f'Wrong Stop-to-start timing: {starts} vs {restarts}')
    if transitions is not None and gaps != transitions:
        raise ValueError(f'Wrong inter-slot timing: {gaps} vs {transitions}')
    if pending or actual != expected:
        raise ValueError(f'Wrong BGM retry timing: {actual} vs {expected}')
    return interrupted


def preview_offsets(log,batch,diagnostics=None):
    """Compare trigger and Stop times including interrupts, relative to each first write."""
    writes, phases, updates = [], [], []
    commands, ownership, priorities, saved = [], [], [], []
    saved_base = 0xd444 + 16*(batch['resumeLoop'][0]-1) if 'savedWrites' in batch else None
    priority_port = f"{0xd441+16*(batch['resumeLoop'][0]-1):04X}" if batch.get('resumeLoop') else None
    keys, register = [], None
    update = -1
    timer = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,value = line.split()
        if access!='W':
            continue
        if port=='F000':
            register = value
            if register=='14':
                timer = int(sec)*10**18+int(frac)
        elif port=='F001' and register=='08' and update>=0 and 'keyUpdates' in batch:
            keys.append([update,int(value,16)])
        if port=='D047' and pc=='00CA':
            update += 1
        if saved_base and update>=0 and saved_base<=int(port,16)<=saved_base+2:
            saved.append([update,int(port,16)-saved_base,int(value,16)])
        if port==priority_port and update>=0:
            priorities.append([update,int(value,16)])
        if port=='D050' and update>=0 and 'ownership' in batch:
            ownership.append([update,int(value,16)])
        if port=='F002' and update>=0 and 'okiUpdates' in batch:
            commands.append([update,int(value,16)])
        if port=='F002' and pc in ('06BD','06E1','06FB'):
            updates.append(update)
            now = int(sec)*10**18+int(frac)
            writes.append(now)
            phases.append(None if timer is None else ((now-timer)*3579545+5*10**17)//10**18)
    if saved_base:
        expected = [[u,i,value] for u,*record in batch['savedWrites'] for i,value in enumerate(record)]
        if saved!=expected:
            raise ValueError(f"Saved loop writes: {saved} vs {expected}")
    if priority_port and priorities!=batch['priorities']:
        raise ValueError(f"Effect priorities: {priorities} vs {batch['priorities']}")
    if 'ownership' in batch and ownership!=batch['ownership']:
        raise ValueError(f"Effect ownership: {ownership} vs {batch['ownership']}")
    if 'okiUpdates' in batch and commands!=batch['okiUpdates']:
        expected = batch['okiUpdates']
        index = next((i for i,pair in enumerate(zip(commands,expected)) if pair[0]!=pair[1]),
                     min(len(commands),len(expected)))
        raise ValueError(f"OKI command {index}: {commands[index:index+1]} vs {expected[index:index+1]}")
    if 'keyUpdates' in batch and keys!=batch['keyUpdates']:
        expected_keys = batch['keyUpdates']
        index = next((i for i,pair in enumerate(zip(keys,expected_keys)) if pair[0]!=pair[1]),
                     min(len(keys),len(expected_keys)))
        raise ValueError(f"YM2151 key write {index}: {keys[index:index+1]} vs {expected_keys[index:index+1]}")
    # The initial interactive effect is a separate batch before the score.
    index = 2 if batch.get('effect') else 0
    residuals = []
    for number,group in enumerate(batch['elapsed'],1):
        if index+len(group)>=len(writes):
            raise ValueError('Missing OKI timestamps')
        if 'attackUpdates' in batch and updates[index]!=batch['attackUpdates'][number-1]:
            raise ValueError(f"Attack {number} at update {updates[index]}, expected {batch['attackUpdates'][number-1]}")
        origin = writes[index]
        phase = phases[index]
        for event,expected in enumerate(group,1):
            index += 1
            measured = ((writes[index]-origin)*3579545+5*10**17)//10**18
            residuals.append(measured-expected)
            if diagnostics and measured!=expected:
                diagnostics(f"{batch['name']} length={batch['lengths'][0]} batch={number} "
                            f"event={event} phase={phase} measured={measured} preview={expected}")
        index += 1
    if index!=len(writes):
        raise ValueError('Extra OKI timestamps')
    return residuals


def verify_retry425(root,mode='--retry425'):
    batches = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs',mode]))
    residuals = []
    for batch in batches:
        log = run(root,'sf2ce',1,dict(batch,okiControls=True))
        residuals.extend(preview_offsets(log,batch,print))
        extra = check_retry425(log,batch['retries'],batch['transitions'],batch['restarts'])
        print(batch['name'],len(batch['restarts']),'restarts,',len(batch['retries']),'retries,',len(batch['transitions']),'transitions matched, timer service:',extra,flush=True)
    if mode in ('--gate425','--duration425','--table425','--table-edge425','--rhythm425','--poly425','--poly-busy425','--poly-effect425','--poly-resume425','--poly-replace425'):
        print(sum(len(b['keyUpdates']) for b in batches),'YM2151 key writes and',
              sum(len(b['attackUpdates']) for b in batches),'OKI attack updates matched')
    if mode in ('--poly425','--poly-busy425','--poly-effect425','--poly-resume425','--poly-replace425'):
        print(sum(len(b['okiUpdates']) for b in batches),'OKI command bytes matched in order and update,',
              sum(len(b['restarts']) for b in batches),'Stop-to-start intervals matched')
    print('Including timer service:',residuals.count(0),'of',len(residuals),
          'offsets exact, observed minus preview clocks:',sorted(set(residuals)))


def check_loop425(log):
    """Check repeated phrase 5 on V1..4 against the driver's own busy reads."""
    last = {}
    groups = []
    early_idle = restarts = scans = 0
    # The benchmark can end partway through V1..4. Only compare scans
    # bounded by consecutive status reads.
    log = log.rpartition(' 05D9 R F002 ')[0].rpartition('\n')[0]

    def check_scan():
        for bit,previous in last.items():
            due = scans-previous >= 2 and not (busy & bit)
            if due != (bit in started):
                raise ValueError(f'Unexpected restart decision at scan {scans}, bit {bit}')

    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        if port != 'F002':
            continue
        value = int(data,16)
        if (pc,access) == ('05D9','R'):
            if groups:
                raise ValueError('Missing retry')
            if scans:
                check_scan()
                last.update(dict.fromkeys(started,scans))
            scans += 1
            busy = value & 15
            early_idle += sum(scans-prev == 1 and not busy & bit for bit,prev in last.items())
            started = []
            continue
        if not scans or access != 'W' or pc != ('06DB','06E1','06F6','06FB')[len(groups)]:
            raise ValueError('Unexpected OKI access')
        groups.append((int(sec)*10**18+int(frac),value))
        if len(groups) == 4:
            bit = groups[1][1] >> 4
            if bit not in (1,2,4,8) or [v for _,v in groups] != [0x85,bit<<4]*2:
                raise ValueError('Unexpected loop pair')
            if started and bit <= started[-1]:
                raise ValueError('Unexpected slot order')
            gap = ((groups[3][0]-groups[1][0])*3579545+5*10**17)//10**18
            if gap != 719:
                raise ValueError(f'Unexpected retry gap {gap}')
            if bit in last:
                restarts += 1
            started.append(bit)
            groups.clear()
    if groups or len(last)!=4 or not restarts:
        raise ValueError('Incomplete SF2CE loop capture')
    check_scan()
    return scans,restarts,early_idle


def joint_cases425():
    batches = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs','--joint425']))
    starts = {(b['reverse'],b['mask']):b['starts'] for b in batches}
    for b in batches:
        reverse,mask = b['reverse'],b['mask']
        order = [3,2,1,0] if reverse else [0,1,2,3]
        # Compensate for staggered latch writes. Longer phrases deliberately
        # stay busy through the first return and form a second cohort.
        sizes = [612,747,867,987] if reverse else [991,868,745,607]
        lengths = [size if mask & (1<<i) else size+300 for i,size in enumerate(sizes)]
        batch = effect_sequence([(0x81,2),(0x80,5)])
        for i in range(4):
            batch['patch'][0x228a+8*i+5] = 6+i
        sends = {30+2*i:37+2*i for i in range(4)}
        sends.update({40+2*i:38+2*v for i,v in enumerate(order)})
        batch.update(sends=sends,lengths=[2]*4+[3500]+lengths,observe=False,okiControls=True,benchSeconds=2)
        groups = [(m,starts[reverse,m]) for m in (mask,15^mask) if m]
        yield reverse,mask,batch,order,groups


def check_joint425(log,order,groups):
    """Check the complete setup and first automatic return of all four voices."""
    setup = []
    for i in range(4):
        setup.extend([0x85,16<<i]*2)
    for i in order:
        setup.extend([8<<i]+[0x86+i,16<<i]*2)
    scans = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        if port!='F002':
            continue
        time = int(sec)*10**18+int(frac)
        value = int(data,16)
        if pc=='05D9' and access=='R':
            if len(scans)==len(groups):
                break
            origin,busy = time,value & 15
            current = None
        elif access=='W' and pc in ('06BD','06DB','06E1','06F6','06FB'):
            if setup:
                if setup.pop(0)!=value:
                    raise ValueError('Unexpected initial loop or interruption')
                continue
            if current is None:
                current = []
                scans.append((15^busy,current))
            clocks = ((time-origin)*3579545+5*10**17)//10**18
            current.append((value,clocks))
    if setup or len(scans)!=len(groups):
        raise ValueError('Incomplete joint loop return')
    for (idle,writes),(mask,starts) in zip(scans,groups):
        if idle!=mask:
            raise ValueError(f'Idle mask {idle} vs {mask}')
        values = [v for start in starts for v in start['commands']]
        if [v for v,_ in writes]!=values:
            raise ValueError(f'Wrong loop commands for mask {mask}')
        expected = [s[k] for s in starts for k in ('clocks','retry')]
        actual = [t for _,t in writes[1::2]]
        if actual!=expected:
            raise ValueError(f'Mask {mask} trigger clocks {actual} vs {expected}')


def check_joint_repeats425(log,groups):
    """Measure a second pass against the observed idle bits in this fixture."""
    # The first logged poll has $D000 = $79 in this fixture.
    by_voice = {s['voice']:s for _,starts in groups for s in starts}
    expected,actual,seen = [],[],0
    poll = 0
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        if port!='F002':
            continue
        time = int(sec)*10**18+int(frac)
        if pc=='05D9' and access=='R':
            poll += 1
            if poll<=129:
                continue
            origin = time
            idle = 15 ^ (int(data,16) & 15)
            if not idle:
                continue
            if poll not in (340,341,360,361) or seen & idle:
                raise ValueError(f'Unexpected repeat at poll {poll}, mask {idle}')
            seen |= idle
            extra = 158 if poll % 4 == 0 else 0
            for voice in range(1,5):
                if idle & (1<<(voice-1)):
                    commands = by_voice[voice]['commands']
                    clocks = 934 + (voice-1)*1444 + extra
                    expected.extend([(poll,v,t) for v,t in zip(commands,(None,clocks,None,clocks+719))])
                    extra += 468
        elif poll>129 and access=='W':
            clocks = ((time-origin)*3579545+5*10**17)//10**18
            actual.append((poll,int(data,16),clocks if pc in ('06E1','06FB') else None))
    if seen!=15 or actual!=expected:
        raise ValueError(f'Unexpected loop repeat writes {actual} vs {expected}')


def check_loop_phase425(log):
    """Effects only, mask 15. Compare complete scans after the one-shots."""
    counts = [0]*4
    poll = 0
    counter = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        value = int(data,16)
        if pc=='00A0' and port=='D000' and access=='W':
            if counter is not None:
                if origin is None or value != ((counter+1)&255):
                    raise ValueError('Missing scan counter')
                phase = counter & 3
                if updates != (['D040','D041','D046','D047','D038'] if phase==0 else []):
                    raise ValueError(f'Unexpected updates at scan {counter}')
                if poll>=109:
                    expected = []
                    for voice in range(4):
                        if idle & (1<<voice):
                            t = 934 + voice*1444 + 468*(len(expected)//4) + (158 if phase==0 else 0)
                            expected.extend([(0x85,None),(16<<voice,t),(0x85,None),(16<<voice,t+719)])
                            counts[phase] += 1
                    if writes!=expected:
                        raise ValueError(f'Poll {poll}, phase {phase}: {writes} vs {expected}')
            counter = value
            updates,writes = [],[]
            origin = None
        if counter is None:
            continue
        if pc=='05D9' and port=='F002' and access=='R':
            if origin is not None:
                raise ValueError('Duplicate status poll')
            poll += 1
            origin = int(sec)*10**18+int(frac)
            idle = 15 ^ (value & 15)
        elif port in ('D040','D041','D046','D047','D038'):
            if origin is None or (port=='D038' and value):
                raise ValueError('Update before poll or active fade')
            updates.append(port)
        elif port=='F002' and access=='W' and origin is not None:
            clocks = ((int(sec)*10**18+int(frac)-origin)*3579545+5*10**17)//10**18
            writes.append((value,clocks if pc in ('06E1','06FB') else None))
    if not sum(counts):
        raise ValueError('Missing loop starts')
    return counts


def loop_fade_cases425():
    for mode in ('solo','fm','mixed'):
        for cmd in (0,0xf8,0xf9):
            if mode=='solo':
                patch=effect_sequence([(0x81,3)])['patch']
                events=[]
            else:
                patch=json.loads(subprocess.check_output(['node',scripts/'cps1_fade_probe.mjs','--loop-'+mode]))['patch']
                patch.update({0x228a:0x81,0x228b:5,0x228c:34 if mode=='mixed' else 18,0x228d:3})
                events=[(45,37,0)]
            if cmd:
                events.append((55,cmd,128))
            yield mode,cmd,dict(patch=patch,okiControls=True,loopPhase425=True,
                lengths=[18]*4+[63],fade425=events,benchSeconds=3,sends={30:37 if mode=='solo' else 1})


def check_loop_fade425(log,mode,cmd):
    """Classify BGM work by observed writes, independently of the fade cost."""
    first=True
    starts=active=0
    trigger=sample=origin=None
    expected_byte={'solo':16,'fm':18,'mixed':34}[mode]
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data=line.split()
        value=int(data,16)
        time=int(sec)*10**18+int(frac)
        if pc=='00A0' and port=='D000':
            phase=value&3
            fading=False
        if pc=='05D9' and port=='F002':
            origin=time
            ym=oki=0
        if port=='D038' and access=='R':
            fading=bool(value)
        if access!='W':
            continue
        if origin is None:
            continue
        if port=='F001':
            if trigger is not None:
                between+=1
            else:
                ym+=1
        if port!='F002':
            continue
        if pc=='06DB':
            sample=value
        if pc=='06E1' and sample==0x85:
            trigger=time
            between=0
            clocks=((time-origin)*3579545+5*10**17)//10**18
            before=(ym,oki-1)
            retry_select=None
            if value!=expected_byte:
                raise ValueError('Wrong effect voice or attenuation')
        if pc=='06F6' and trigger is not None:
            retry_select=value
        if pc=='06FB' and trigger is not None:
            if (retry_select,value)!=(0x85,expected_byte):
                raise ValueError('Wrong effect retry')
            gap=((time-trigger)*3579545+5*10**17)//10**18
            trigger=None
            if first:
                first=False
                continue
            if fading and (phase or not cmd):
                raise ValueError('Unexpected fade update')
            extra=(160 if cmd==0xf8 else 161) if fading else 0
            if mode=='mixed':
                # Fixture-specific V1 activity before V2. Not a general BGM model.
                base={(0,0):2983,(1,0):3170,(7,4):10772,(7,0):10468}.get(before) if not phase else 2343
            else:
                base=934 if phase else 1092
            retry=719
            if mode=='fm':
                retry={0:1095,1:1282,7:7954}.get(between) if not phase else 757
            if base is None or clocks!=base+extra or gap!=retry:
                raise ValueError(f'{mode} phase {phase}, work {before}/{between}, clocks {clocks}, retry {gap}')
            starts+=1
            active+=int(fading)
        oki+=1
    if trigger is not None or not starts or (cmd and not active):
        raise ValueError('Incomplete fade comparison')
    return starts,active


def loop_end_poll425(trial):
    if 'songFrame' in trial:
        if trial.get('ch',8)<8:
            return 300
        # Later song requests leave fewer closed scans in three seconds.
        return 512 if trial['songFrame']>=43 else 552
    return 606 if trial.get('overloaded') else 623


def check_loop_work425(log,trial,*,check_busy=False):
    """Compare closed scans. Shifted runs include the manual command."""
    overloaded=trial.get('overloaded',False)
    shifted='sendFrame' in trial
    manual=trial.get('manualPoll',62 if overloaded else 64)
    first=62 if shifted else 65
    latch=None
    song_shift='songFrame' in trial
    startup_writes=[0]*62
    fm_trace=trial.get('fmWrites')
    fm_bytes=[]
    address=None
    song_seen=not song_shift
    end=loop_end_poll425(trial)
    poll=starts=0
    writes=[]
    next_idle=None
    # Two nibbles per byte, pin 7 high at 1 MHz.
    duration=trial.get('effectLength',63)*2*132*10**12
    bit=1<<(trial['voice']-1)
    effect=[0x85,16<<(trial['voice']-1)]*2

    def check_scan():
        nonlocal next_idle
        music=trial.get('music',{}).get(str(poll),[])
        values=[value for _,value,_ in writes]
        if check_busy and (values==music)!=(poll<manual or busy or poll==manual+1):
            raise ValueError(f'Poll {poll} restart disagrees with busy bit')
        if values==music:
            return 0
        # The effect may fall between two different BGM tracks.
        offset=trial['offsets'].get(str(poll),0) if music else 0
        expected=music[:offset]+effect+music[offset:]
        if values!=expected:
            raise ValueError(f'Poll {poll} bytes {values} vs {expected}')
        group=writes[offset:offset+4]
        if [pc for pc,_,_ in group]!=['06DB','06E1','06F6','06FB']:
            raise ValueError(f'Poll {poll} wrong effect write order')
        clocks=trial['timing'][poll]
        trigger=group[1][2]
        for label,delta in [('clocks',trigger-origin),('retry',group[3][2]-trigger)]:
            actual=(delta*3579545+5*10**17)//10**18
            if actual!=clocks[label]:
                raise ValueError(f"Poll {poll} {label} {actual} vs {clocks[label]}")
        if shifted:
            end_tick=trigger*7575//10**18+2*trial.get('effectLength',63)
            next_idle=(end_tick*10**18+7574)//7575
        else:
            next_idle=trigger+duration
        return int(poll!=manual)

    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,op,port,val=line.split()
        now=int(sec)*10**18+int(frac)
        if not song_seen:
            # SEND is a host write. A scan can precede the Z80 latch read.
            song_seen=(pc,op,port,val)==('0044','R','F008','01')
            continue
        if fm_trace is not None and poll and op=='W':
            if port=='F000':
                address=int(val,16)
            elif port=='F001' and address not in (0x10,0x11,0x14):
                fm_bytes.extend((address,int(val,16)))
        if song_shift and 0<poll<first and port=='F000' and op=='W' and val not in ('10','11','14'):
            startup_writes[poll]+=1
        if shifted and latch is None and (pc,op,port,val)==('0044','R','F008','25'):
            latch=now
        if port!='F002':
            continue
        if pc=='05D9' and op=='R':
            if shifted and poll==end:
                break
            if fm_trace is not None and poll:
                position=poll+trial['shift']
                expected=fm_trace[position//4-1] if position%4==0 else []
                if fm_bytes!=expected:
                    index=next((i for i,(a,b) in enumerate(zip(fm_bytes,expected)) if a!=b),
                               min(len(fm_bytes),len(expected))) & ~1
                    raise ValueError(f'Poll {poll} FM write {index//2+1}: '
                                     f'{fm_bytes[index:index+2]} vs {expected[index:index+2]}')
                fm_bytes.clear()
            if poll>=first:
                starts+=check_scan()
            # Exclude the manual command and its recovery scan. The
            # unloaded Z80 waits in whole 42-clock idle iterations.
            if check_busy and poll>=(1 if song_shift else 62 if shifted else 64 if overloaded else 66):
                actual=((now-origin)*3579545+5*10**17)//10**18
                interval=trial['timing'][poll]['interval']
                if abs(actual-interval)>=(1 if overloaded or song_shift else 42):
                    raise ValueError(f'Poll {poll} interval {actual} vs {interval}')
            writes.clear()
            poll+=1
            origin=now
            if shifted and poll==first:
                anchor=now
                if song_shift:
                    setup=4-trial['shift']
                    for scan in range(1,first):
                        age=scan-setup
                        count=22 if not age else 0
                        if age>=12 and age%4==0:
                            count=7 if (age-12)%8==0 else 1
                        if startup_writes[scan]!=count*trial.get('ch',8):
                            raise ValueError(f'Unexpected FM write count at poll {scan}')
                if song_shift and round((anchor/10**18-trial['origin'])*3579545):
                    raise ValueError(f"Unexpected BGM origin at poll {poll}")
            if shifted and poll==manual:
                if latch is None or abs(round((latch-anchor)*3579545/10**18)-trial['latch'])>100:
                    raise ValueError('Unexpected command latch phase')
            if check_busy and poll>=first:
                busy=bool(int(val,16)&bit)
                if (next_idle is None and poll>manual) or busy!=(next_idle is not None and origin<next_idle):
                    raise ValueError(f'Poll {poll} unexpected sample end')
                if busy!=trial['timing'][poll]['busy']:
                    raise ValueError(f'Poll {poll} predicted busy bit differs')
        elif not shifted and poll==manual and pc=='06E1' and op=='W' and int(val,16)==effect[1]:
            next_idle=now+duration
        elif op=='W' and poll>=first:
            writes.append((pc,int(val,16),now))
    if check_busy and poll!=end:
        raise ValueError(f'Incomplete rhythm run: {poll} polls')
    # The three-second capture can end midway through the final pair.
    # Only closed scans count. Still reject an unexpected command prefix.
    if overloaded or song_shift:
        expected=[] if busy else effect
        if [value for _,value,_ in writes]!=expected[:len(writes)]:
            raise ValueError('Unexpected partial final effect')
    elif writes or check_busy:
        starts+=check_scan()
    if not starts:
        raise ValueError('Incomplete loop work comparison')
    return starts


def check_overrun_stop(log, trial, target):
    multi = 'pairs' in trial
    if multi:
        event = trial
        pairs = trial['pairs']
        mask = 15
    else:
        event = trial['timing'][target]
        mask = 1 << (trial['voice']-1)
        pairs = [(trial['voice'],event['clocks'],event['clocks']+event['retry'])]
    idle = sum(1 << (voice-1) for voice,_,_ in pairs)
    poll = 0
    intervals = trial.get('intervals',[])
    start = target-len(intervals)
    writes, reads, requests = [], [], []
    before_read = trial.get('beforeRead', False)
    joint = 'writes' in trial
    replace = joint or 'commands' in trial
    command = '29' if replace else 'F2'
    status = []
    sends, latch_reads = [], []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, raw = line.split()
        stamp = int(sec)*10**18+int(frac)
        value = int(raw,16)
        if (pc,op,port)==('05D9','R','F002'):
            poll += 1
            if start < poll <= target:
                duration = round((stamp-previous)*3579545/10**18)
                # Only a poll that has caught up can include a 42-clock idle pass.
                tolerance = 42 if poll==target and trial.get('recovered') else 0
                if abs(duration-intervals[poll-start-1]) > tolerance:
                    raise ValueError(f'Unexpected preceding FM scan duration {duration} at poll {poll}')
            if start <= poll < target:
                previous = stamp
                if value & mask != mask:
                    raise ValueError('Effect ended before recovery')
            if poll == target:
                origin = stamp
                if value & mask != mask ^ idle:
                    raise ValueError('Unexpected busy slots at overrun')
        if poll < target:
            continue
        clocks = round((stamp-origin)*3579545/10**18)
        if replace and (pc,op,port)==('05D9','R','F002'):
            status.append((clocks,value & 15))
        if (op,port)==('W','F002'):
            writes.append((pc,value,clocks))
        if joint and (pc,op,port)==('0044','R','F008'):
            latch_reads.append((clocks,value))
        if joint and (op,port)==('SEND','800180'):
            sends.append((clocks,value))
        if (pc,op,port,raw)==('06E1' if before_read else '06F6','SEND','800180',command):
            requests.append(clocks)
        if (pc,op,port,raw)==('0044','R','F008',command):
            reads.append(clocks)
    expected = []
    for voice,first,retry in pairs:
        sample = 132+voice if multi else 133
        trigger = 8 << voice
        expected.extend([('06DB',sample,first-30),('06E1',trigger,first),
                         ('06F6',sample,retry-26),('06FB',trigger,retry)])
    if replace:
        requested = pairs[trial['index']][2]-26
        if joint:
            if len(status)<5:
                raise ValueError('Incomplete joint capture')
            if 'targets' in trial:
                count=len(trial['targets'])
                times=([pairs[0][1],requested,pairs[0][2]] if trial['early']
                       else [pair[2]-26 for pair in pairs[:count]])
                before_read=trial['early']
                if trial.get('window')=='21':
                    times=[pairs[0][1],requested,pairs[1][2]-26]
                elif trial.get('window')=='12':
                    times=[requested,pairs[1][2]-26,pairs[1][2]]
            else:
                times=[pairs[0][1] if before_read else requested,pairs[trial['secondIndex']][2]-26]
            if sends!=[(t,41+i) for i,t in enumerate(times)]:
                raise ValueError('Unexpected request times')
            # Each latch read must see the latest host write. Repeated reads
            # of an unchanged command do not dispatch another effect.
            seen=[]
            for t,value in latch_reads:
                if t<times[0] or t>=status[4][0]:
                    continue
                if value!=max(v for at,v in sends if at<=t):
                    raise ValueError('Unexpected sound latch value')
                if not seen or seen[-1][1]!=value:
                    seen.append((t,value))
            expected_reads=sends[-1:] if before_read else sends
            if trial.get('window')=='21':
                expected_reads=sends[1:]
            elif trial.get('window')=='12':
                expected_reads=sends[::2]
            if ([v for _,v in seen]!=[v for _,v in expected_reads] or
                    (seen[-1][0]<status[1][0])!=trial.get('shared',True)):
                raise ValueError('Unexpected latch order for joint effects')
            for effect in trial['writes']:
                stop,first,retry = effect['times']
                expected.extend(zip(['06BD','06DB','06E1','06F6','06FB'],effect['commands'],
                                    [stop,first-30,first,retry-26,retry],strict=True))
            end=4
            if 'returns' in trial:
                end=len(trial['polls'])
                if len(status)<=end:
                    raise ValueError('Missing post-effect scans')
                for i,(predicted,busy) in enumerate(trial['polls']):
                    observed,actual_busy=status[i]
                    # A timer service can straddle poll 103. The driver
                    # catches up at 110 with a final 42-clock idle pass.
                    delta=observed-predicted
                    if actual_busy!=busy or (delta and not (i==3 and delta==-570 or i==10 and abs(delta)<=42)):
                        raise ValueError(f'Unexpected poll {target+i}: {delta} clocks, busy {actual_busy} vs {busy}')
                for voice,first,retry in trial['returns']:
                    bit=1<<(voice-1)
                    i=next(j for j,(_,busy) in enumerate(status[1:end],1) if not busy & bit)
                    shift=status[i][0]-trial['polls'][i][0]
                    first+=shift
                    retry+=shift
                    if not status[i][0]<first<retry<status[i+1][0]:
                        raise ValueError('Return outside first idle scan')
                    expected.extend([('06DB',132+voice,first-30),('06E1',16*bit,first),
                                     ('06F6',132+voice,retry-26),('06FB',16*bit,retry)])
            actual = [w for w in writes if w[2]<status[end][0]]
            if actual!=expected:
                raise ValueError(f'Unexpected joint effects {actual} vs {expected}')
            return len(expected)
        if requests!=[requested] or not reads or reads[0]<=requested:
            raise ValueError('Unexpected replacement latch order')
        if trial['commands']:
            stop,first,retry = trial['times']
            if reads[0]>=stop:
                raise ValueError('Replacement before latch')
            # After catching up, allow one idle pass for the entire
            # dispatch, never independent slack between commands.
            offset = 0
            if trial.get('recovered') and len(writes)>len(expected):
                offset = writes[len(expected)][2]-stop
                if abs(offset)>42:
                    raise ValueError(f'Unexpected dispatch offset {offset}')
            times = [stop,first-30,first,retry-26,retry]
            expected.extend(zip(['06BD','06DB','06E1','06F6','06FB'],trial['commands'],
                                (t+offset for t in times),strict=True))
        if writes[:len(expected)]!=expected:
            raise ValueError(f'Unexpected replacement {writes[:len(expected)]} vs {expected}')
        # Every later pair must be from an original loop. Equal priority
        # removes just the target. Check through the end of the capture.
        tail=writes[len(expected):]
        if trial['commands'] and trial['resume']:
            bit = 1 << (trial['voice']-1)
            idle = next((i for i,(t,busy) in enumerate(status) if t>retry and not busy & bit),None)
            if idle is None or idle+1>=len(status) or not any(
                    pc=='06E1' and v==16*bit and status[idle][0]<t<status[idle+1][0]
                    for pc,v,t in tail):
                raise ValueError('Loop missed the first idle scan after the one-shot')
        seen=set()
        for i in range(0,len(tail),4):
            voice=tail[i][1]-132
            if not 1<=voice<=4:
                raise ValueError('Unexpected sample after replacement')
            seen.add(voice)
            block=[('06DB',132+voice),('06E1',8<<voice),('06F6',132+voice),('06FB',8<<voice)]
            if [(pc,v) for pc,v,_ in tail[i:i+4]]!=block[:len(tail[i:i+4])]:
                raise ValueError('Unexpected loop pair after replacement')
        if seen != ({1,2,3,4} if trial['resume'] else {1,2,3,4}-{trial['voice']}):
            raise ValueError(f'Unexpected returning voices {seen}')
        return len(expected)
    if writes[:-1]!=expected or writes[-1][:2]!=('05CC',8*mask):
        raise ValueError(f'Unexpected overrun commands {writes[:17]} vs {expected}')
    stop = writes[-1][2]
    requested = pairs[trial.get('index',0)][2]-26
    if requests!=[requested] or not reads or not requested<reads[0]<stop:
        raise ValueError('Unexpected overrun latch order')
    if abs(stop-event['stop'])>42:
        raise ValueError(f'Unexpected overrun stop at {stop}')
    return stop-event['stop']


def verify_group_overrun(root, phase=0, replace=False, joint=False, before_read=False, burst=False, mixed=False, effect_bytes=None):
    if burst:
        joint=replace=True
        mode='--loop-mixed-burst' if mixed else '--loop-effect-burst'
    elif before_read:
        joint=replace=True
        mode='--loop-before-read'
    elif joint:
        mode='--loop-joint-effects'
    elif phase==8:
        mode='--loop-inherited-replace' if replace else '--loop-inherited-stop'
    elif replace:
        mode='--loop-replace'+str(phase or '')
    else:
        mode=['--loop-group-stop','--loop-carry-stop','--loop-carry2-stop','--loop-carry3-stop'][phase]
    target=100+phase
    args=[] if effect_bytes is None else [str(effect_bytes)]
    trials=json.loads(subprocess.check_output(['node',scripts/'cps1_fade_probe.mjs',mode,*args]))
    # Midpoint between the preceding and target polls, relative to each manual trigger,
    # rounded to whole sample bytes. Longer companions stay busy.
    sizes={3:[536,473,411,325],4:[536,473,410,318],5:[536,473,410,309],
           6:[536,472,410,302],7:[536,471,410,302],8:[536,462,404,302]}
    if phase==1:
        sizes={3:[559,496,434,348],4:[563,500,437,345],5:[567,504,441,340],
               6:[571,507,445,337],7:[575,510,449,341],8:[579,505,446,345]}
    elif phase==2:
        sizes={3:[578,515,453,367],4:[586,523,460,368],5:[594,531,468,367],
               6:[602,538,476,368],7:[610,545,484,376],8:[618,544,485,384]}
    elif phase==3:
        sizes={3:[586,522,460,375],4:[593,530,467,375],5:[601,538,475,375],
               6:[609,545,483,375],7:[617,552,491,383],8:[626,552,493,391]}
    elif phase==8:
        sizes={8:[671,597,538,437]}
    if len(trials)!=(180 if mixed else 128 if burst else 60 if before_read else 180 if joint else len(sizes)*(24 if replace else 28)):
        raise ValueError('Unexpected multi-loop case count')
    if effect_bytes is not None:
        trials=[t for t in trials if t['window']=='111' and len(set(t['targets']))==3
                and t['levels']==[10,9,11]]
        if len(trials)!=4 or any(t['effectBytes']!=effect_bytes for t in trials):
            raise ValueError('Unexpected effect length sweep')
    for trial in trials:
        ch,idle,index=trial['ch'],trial['idle'],trial['index']
        lengths=[size if idle & (1<<i) else 2048 for i,size in enumerate(sizes[ch])]
        batch=dict(patch=trial['patch'],okiControls=True,loopPhase425=True,
                   lengths=[18]*4+lengths,sends={30:1,45:37,46:38,47:39,48:40},
                   benchSeconds=2,stopPoll=target,stopIndex=index)
        if replace:
            batch['pollCommand']=41
            size=trial.get('effectBytes',63)
            batch['lengths'].append(size)
            if joint:
                if burst:
                    batch.update(secondIndex=1,secondCommand=42)
                    if mixed:
                        batch['window']=trial['window']
                    if len(trial['targets'])==3:
                        batch.update(thirdCommand=43,beforeRead=trial['early'])
                        batch['lengths'].append(size)
                elif before_read:
                    batch.update(beforeRead=True,secondIndex=1,secondCommand=42)
                else:
                    batch.update(secondIndex=trial['secondIndex'],secondCommand=42)
                batch['lengths'].append(size)
            count=check_overrun_stop(run(root,'sf2ce',1,batch),trial,target)
            print('poll',target,'FM',ch,'idle',idle,'target',trial.get('targets',trial.get('voice')),'priority',trial['priority'],'bytes',count,flush=True)
            continue
        error=check_overrun_stop(run(root,'sf2ce',1,batch),trial,target)
        print('SF2CE FM tracks',ch,'idle mask',idle,'stop index',index,'error',error,flush=True)


def verify_overrun_stop(root):
    trials=json.loads(subprocess.check_output(['node',scripts/'cps1_fade_probe.mjs','--loop-load-work']))
    count=0
    for trial in trials:
        indices=[i for i,e in enumerate(trial['timing']) if e and 'stop' in e]
        if not indices:
            continue
        for target in (indices[0],next(i for i in indices if i>125)):
            batch=dict(patch=trial['patch'],okiControls=True,loopPhase425=True,
                       lengths=[trial['length']]*4+[trial['effectLength']],
                       sends={30:1,45:37},benchSeconds=2,stopPoll=target)
            error=check_overrun_stop(run(root,'sf2ce',1,batch),trial,target)
            print('SF2CE FM tracks',trial['ch'],'V',trial['voice'],'poll',target,'error',error,flush=True)
            count+=1
    if count!=24:
        raise ValueError(f'Expected 24 overrun cases, got {count}')


def verify_loop_work425(root,mode='--loop-work'):
    trials=json.loads(subprocess.check_output(['node',scripts/'cps1_fade_probe.mjs',mode]))
    for trial in trials:
        ch,v=trial['ch'],trial['voice']
        batch=dict(patch=trial['patch'],okiControls=True,loopPhase425=True,
                   lengths=[trial['length']]*4+[trial['effectLength']],sends={30:1,trial.get('sendFrame',45):37},benchSeconds=3)
        if 'songFrame' in trial:
            batch['songFrame']=trial['songFrame']
        if 'songFrame' in trial and ch<8:
            batch['benchSeconds']=2
        timed='sendFrame' in trial or mode in ('--loop-rhythm-work','--loop-load-work','--loop-sustained-work')
        starts=check_loop_work425(run(root,'sf2ce',1,batch),trial,check_busy=timed)
        if timed:
            window=slice(65,606) if trial['overloaded'] else slice(66,624)
            if 'sendFrame' in trial:
                window=slice(trial['manualPoll']+2,loop_end_poll425(trial))
            expected=sum(not event['busy'] for event in trial['timing'][window])
        else:
            expected=110 if (ch,v)==(1,4) else 111
        if starts!=expected:
            raise ValueError(f'Unexpected restart count {starts}')
        if 'fmMask' in trial:
            print(f"FM mask ${trial['fmMask']:02X}",end=' ')
        print('song',trial.get('songFrame',30),'send',trial.get('sendFrame',45),'FM',ch,'V',v,'gate',trial.get('gate',0),'OKI',trial['pattern'],trial['length'],
              'volume',trial['volume'],'rest',trial['rest'],'effect bytes',trial['effectLength'],'starts',starts,flush=True)


def verify_loop_fade425(root):
    for mode,cmd,batch in loop_fade_cases425():
        log=run(root,'sf2ce',batch['sends'][30],batch)
        result=check_loop_fade425(log,mode,cmd)
        counts=(124,26) if mode=='solo' else (111+int(cmd==0xf8),25)
        if result!=(counts[0],counts[1] if cmd else 0):
            raise ValueError(f'Unexpected starts and active updates {result}')
        print(mode,hex(cmd),result,flush=True)


def verify_loop_phase425(root):
    for reverse,mask,batch,_,_ in joint_cases425():
        if mask!=15:
            continue
        for length in (3500,63,128,257,511):
            batch['lengths'][4] = length
            log = run(root,'sf2ce',37,dict(batch,loopPhase425=True))
            counts = check_loop_phase425(log)
            if sum(counts)!={3500:8,63:216,128:120,257:61,511:32}[length]:
                raise ValueError(f'Unexpected restart count for {length} bytes: {counts}')
            print(reverse,length,counts,flush=True)


def verify_joint425(root):
    for reverse,mask,batch,order,groups in joint_cases425():
        log = run(root,'sf2ce',37,batch)
        check_joint425(log,order,groups)
        check_joint_repeats425(log,groups)
        print('Reverse' if reverse else 'Forward',mask,'matched',flush=True)


def verify_loop425(root):
    for length in (2,11,16,200,240):
        batch = effect_sequence([(0x81,3)])
        batch.update(okiControls=True,observe=False,lengths=[2]*4+[length])
        log = run(root,'sf2ce',37,batch)
        print(length,'bytes, scans/restarts/first idle polls skipped:',check_loop425(log),flush=True)


def priority_case(first, second, priority):
    return effect_sequence([(first,3),(second,priority)])


def song_cases():
    batches = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs','--oki-song']))
    base = next(b for b in batches if not b['early'] and b['name']=='bus-256-4')
    for voice in range(4):
        target = 0xf3+voice
        for cmd,switch,rank in [
            (0,False,0),(0xf0,False,0),(0xf1,False,0),(0xf2,False,0),
            (target,False,0),(0xf7,False,0),(0,True,1),(0xf2,True,1),
            (target,True,1),(target,True,3),
        ]:
            batch = priority_case(0x81,0x80,rank)
            batch['patch'].update(base['patch'])
            sends = {30:1,35:0x25+2*voice}
            if cmd:
                sends[36] = cmd
            if switch:
                sends[38] = 2
                sends[43] = 0x26+2*voice
            batch.update(songProbe=True,lengths=[2048]*6,sends=sends)
            yield (voice,cmd,switch,rank),batch


def check_song(params,observations,ram):
    voice,cmd,switch,rank = params
    mask = 1 << voice
    keep_effect = cmd in (0,0xf1,0xf7)
    keep_song = cmd not in (0xf0,0xf7)
    stale = cmd in (0xf5,0xf6)
    accepted = switch and not keep_effect and (not stale or rank==3)

    # Stop commands at $05CC are separate from per-note $06BD retriggers.
    stops = [15]  # initial song setup
    if cmd==0xf0:
        stops.append(15)
    elif cmd==0xf7:
        stops.append(15^mask)
    elif not keep_effect:
        stops.append(mask)
    if switch:
        stops.append(15^mask if keep_effect else 15)
    if [v for _,pc,v,*_ in observations if pc=='05CC'] != [8*m for m in stops]:
        raise ValueError(f'Unexpected song stop masks: {params}')

    # Separate the eight-channel key sweep from individual FM4 attacks.
    sweep = list(range(8))
    keys = sweep+[3]
    if not keep_song:
        keys += sweep
    elif switch:
        keys += [3]+sweep+[3]*3
    else:
        keys += [3]*2
    if [row[2] for row in ram if row[0]=='key'] != keys:
        raise ValueError(f'Unexpected FM key sequence: {params}')

    owners = [mask]
    if not keep_effect:
        owners.append(0)
    if accepted:
        owners.extend([mask,0])
    if [row[2] for row in ram if row[0]==1] != owners:
        raise ValueError(f'Unexpected effect ownership: {params}')
    priorities = [3]*3 if keep_effect else [3] if stale else [3,0]
    if accepted:
        priorities.extend([rank,0])
    if [row[1] for row in ram if row[0]==0xd441+16*voice] != priorities:
        raise ValueError(f'Unexpected effect priority: {params}')

    for slot,events in enumerate(effect_commands(observations)):
        starts = [slot+1]
        target = slot==voice
        if target:
            starts.append(5)
        if keep_song and not (target and keep_effect):
            starts.extend([slot+1]*(1 if switch else 2))
        if switch and not (target and keep_effect):
            rotated = (slot+1)%4+1
            starts.extend([rotated,6] if target and accepted else [rotated]*3)
        if target and keep_effect:
            starts.extend([5,5])
        if [v for v in events if isinstance(v,int)] != starts:
            raise ValueError(f'Unexpected OKI starts: {params} V{slot+1} {events}')


def end_cases():
    batches = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs','--oki-song']))
    base = next(b for b in batches if not b['early'] and b['name']=='bus-128-4')
    for voice in range(4):
        loop = (voice+1)%4
        for cmd in (0xf2,0xf7):
            for length in (160,220,235,250,300,400):
                batch = priority_case(0x81,0x80,3)
                batch['patch'].update(base['patch'])
                sends = {30:1,32:0x25+2*loop,35:0x26+2*voice,39:cmd}
                batch.update(songProbe=True,endProbe=True,lengths=[2048]*5+[length],sends=sends)
                yield (voice,cmd,length),batch


def check_end(params,observations,ram,table):
    voice,cmd,length = params
    single = 1 << voice
    loop = 1 << ((voice+1)%4)
    both = single | loop
    reads = ('0452','0453') if cmd==0xf2 else ('04CA',)
    snapshots = [(pc,value) for kind,pc,value in (r for r in ram if len(r)==3)
                 if kind=='read' and pc in reads]
    if not snapshots or snapshots[0][1] not in (loop,both):
        raise ValueError(f'Missing owner snapshot: {params}')
    mask = snapshots[0][1]
    if snapshots != [(pc,mask) for pc in reads]:
        raise ValueError(f'Owner changed across control reads: {params}')
    owners = [loop,both]
    if mask==loop or cmd==0xf7:
        owners.append(loop)
    if cmd==0xf2:
        owners.append(0)
    if [row[2] for row in ram if row[0]==1] != owners:
        raise ValueError(f'Unexpected owner sequence: {params}')
    stops = [(v,pre,post) for _,pc,v,pre,post,_,_ in observations if pc=='05CC']
    if len(stops)!=2 or stops[0]!=(0x78,0,0):
        raise ValueError(f'Unexpected control count: {params}')
    value,before,after = stops[1]
    if value!=table[str(cmd)][mask] or after!=before & ~(value>>3):
        raise ValueError(f'Stop disagrees with ownership: {params} {mask} {stops}')
    if before not in (15,15^single) or (mask==loop and before==15):
        raise ValueError(f'Unexpected pre-stop status: {params}')
    for slot,events in enumerate(effect_commands(observations)):
        bit = 1 << slot
        starts = [6 if bit==single else 5 if bit==loop else slot+1]
        if cmd==0xf2:
            starts.extend([slot+1]*2)
        elif bit==loop:
            starts.extend([5,5])
        if [v for v in events if isinstance(v,int)] != starts:
            raise ValueError(f'Unexpected OKI starts: {params} {slot} {events}')
    return 'released' if mask==loop else 'busy' if before==15 else 'ended-owned'


def end_sweep(root):
    table = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs','--oki-stop-table']))
    coverage = set()
    def verify(params,obs,ram):
        state = check_end(params,obs,ram,table)
        coverage.add((*params[:2],state))
        print(state,end=' ')
    song_sweep(root,end_cases,verify)
    if len(coverage)!=4*2*3:
        raise ValueError('Missing a voice, control or end state')


def multi_cases():
    batches = json.loads(subprocess.check_output(['node',scripts/'cps1_bus_probe.mjs','--oki-song']))
    base = next(b for b in batches if not b['early'] and b['name']=='bus-128-4')
    for mask in range(3,16):
        if mask.bit_count() < 2:
            continue
        commands = [0,0xf2,0xf7]
        if mask==15:
            commands.extend([0xf0,0xf3,0xf4,0xf5,0xf6,2])
        for cmd in commands:
            batch = effect_sequence([(0x81,3)])
            batch['patch'].update(base['patch'])
            sends = {30:1}
            for voice in range(4):
                if mask & (1<<voice):
                    sends[32+voice] = 0x25+voice
            if cmd:
                sends[39] = cmd
            batch.update(songProbe=True,lengths=[2048]*5,sends=sends)
            yield (mask,cmd),batch


def check_multi(params,observations,ram):
    mask,cmd = params
    released = 0
    if cmd in (0xf0,0xf2):
        released = mask
    elif 0xf3 <= cmd <= 0xf6:
        released = 1 << (cmd-0xf3)
    stopped = 15^mask if cmd in (2,0xf7) else released
    expected = [(0x78,0,0)]  # song setup
    if stopped:
        expected.append((8*stopped,15,15^stopped))
    actual = [(value,pre,post) for _,pc,value,pre,post,_,_ in observations if pc=='05CC']
    if actual != expected:
        raise ValueError(f'Unexpected stop mask or status {params}: {actual}')

    owners = []
    for bit in (1,2,4,8):
        if mask & bit:
            owners.append(mask & (2*bit-1))
    if released:
        owners.append(mask^released)
    if [row[2] for row in ram if row[0]==1] != owners:
        raise ValueError(f'Unexpected effect ownership: {params}')

    # Song 2 replaces the partially played first score; controls $F0/$F7
    # issue a key sweep but no further FM4 attacks.
    sweep = list(range(8))
    keys = sweep+[3]
    if cmd in (0xf0,0xf7,2):
        keys += sweep
        if cmd==2:
            keys += [3]*3
    else:
        keys += [3]*2
    if [row[2] for row in ram if row[0]=='key'] != keys:
        raise ValueError(f'Unexpected FM key sequence: {params}')

    for slot,events in enumerate(effect_commands(observations)):
        bit = 1 << slot
        if mask & bit:
            starts = [5] if released & bit else [5]*3
            if released & bit and cmd!=0xf0:
                starts += [slot+1]*2
        else:
            starts = [slot+1]*(1 if cmd==0xf7 else 3)
        if [v for v in events if isinstance(v,int)] != starts:
            raise ValueError(f'Unexpected OKI starts: {params} V{slot+1} {events}')


def song_sweep(root,cases=song_cases,verify=check_song):
    for params,batch in cases():
        writes,obs,ram = run(root,'sf2ce',1,batch)
        control,_,control_ram = run(root,'sf2ce',1,dict(batch,observe=False))
        if writes != control or ram != control_ram:
            raise ValueError('Status taps changed song behavior')
        verify(params,obs,ram)
        replay_busy(batch['lengths'],writes,obs)
        print(params,'writes',len(writes),flush=True)


def extended_cases():
    # (sample type, priority). Numbers in the expected sequences are phrase IDs.
    a,b = 0x80,0x81
    for name,records,prefix,repeat,stops in [
        ('zero-alone',[(b,0)],[5],None,0),
        ('zero-tie',[(b,0),(b,0)],[5,6],None,1),
        ('zero-first',[(b,0),(a,1)],[5,6],None,1),
        ('zero-lower',[(a,3),(b,0)],[5],None,0),
        ('zero-vs-loop',[(b,3),(a,0)],[5],5,0),
        ('restore',[(b,3),(a,5),(a,7)],[5,6,7],5,2),
        ('replace',[(b,3),(a,5),(b,4)],[5,6],7,1),
        ('retain',[(b,3),(a,5),(b,2)],[5,6],5,1),
        ('replace-equal',[(b,3),(a,5),(b,3)],[5,6],7,1),
        ('lower-single',[(b,3),(a,5),(a,3)],[5,6],5,1),
        ('new-loop',[(b,3),(a,5),(b,7)],[5,6,7],7,2),
    ]:
        yield name,effect_sequence(records),(prefix,repeat,stops)
    for frame in (37,38):
        for cmd in (0xf0,0xf2,0xf3,0xf4,0xf5,0xf6):
            for rank in (1,3):
                batch = priority_case(0x81,0x80,rank)
                batch['sends'] = {30+2*i:0x25+2*i for i in range(4)}
                batch['sends'][frame] = cmd
                batch['sends'].update({42+2*i:0x26+2*i for i in range(4)})
                yield f'cancel-{cmd:02x}-{rank}-{frame}',batch,(cmd,rank)


def effect_commands(observations, *, require_busy=True):
    # Earlier voices can continue looping during the later pairs.
    by_mask = {1:[],2:[],4:[],8:[]}
    for index,row in enumerate(observations):
        _,pc,value,*_ = row
        if pc in ('06BD','05CC'):
            for mask in by_mask:
                if (value >> 3) & mask:
                    by_mask[mask].append(row)
            continue
        elif pc in ('06DB','06F6'):
            target = observations[index+1][2] >> 4
        else:
            target = value >> 4
        by_mask[target].append(row)
    for voice,(mask,rows) in enumerate(by_mask.items()):
        cursor = 0
        phrases = []
        while cursor < len(rows):
            if rows[cursor][1] in ('06BD','05CC'):
                _,pc,value,before,after,_,_ = rows[cursor]
                if after & mask or (pc=='06BD' and (value!=8*mask or (require_busy and not before & mask))):
                    raise ValueError('Expected active effect to stop')
                phrases.append(pc)
                cursor += 1
                continue
            block = rows[cursor:cursor+4]
            phrase = block[0][2]-128
            if [row[1:3] for row in block] != [('06DB',128+phrase),('06E1',16*mask),
                                                ('06F6',128+phrase),('06FB',16*mask)]:
                raise ValueError('Unexpected effect command order')
            if block[1][3] & mask or not block[1][4] & mask or not block[3][3] & mask:
                raise ValueError('Unexpected busy state on effect start')
            phrases.append(phrase)
            cursor += 4
        yield phrases


def check_priority(first,second,priority,observations,ram):
    # First effect A has priority 3. B is the challenger.
    interrupt = priority >= 3
    if second == 0x81 and (interrupt or first == 0x80):
        repeat,rank = 6,priority
    elif first == 0x81 and priority != 3:
        repeat,rank = 5,3
    else:
        repeat,rank = None,0
    for voice,commands in enumerate(effect_commands(observations)):
        if commands.count('06BD') != int(interrupt) or (interrupt and commands[1:2] != ['06BD']):
            raise ValueError('Expected active effect to stop')
        phrases = [p for p in commands if p!='06BD']
        prefix = [5,6] if interrupt else [5]
        if phrases[:len(prefix)] != prefix:
            raise ValueError(f'Wrong winner: {phrases}')
        tail = phrases[len(prefix):]
        if (repeat and len(tail)<2) or any(p!=repeat for p in tail):
            raise ValueError(f'Unexpected restarts {phrases} expected {repeat}')
        base = 0xd440+16*voice
        active = [v for a,v in ram if a==base+1]
        expected = [3]+([priority] if interrupt else [])+[rank]*(len(tail) if repeat else 1)
        if active != expected:
            raise ValueError(f'Unexpected active priorities {active} vs {expected}')
        saved = [v for a,v in ram if a==base+4]
        if (saved or [0])[-1] != rank:
            raise ValueError(f'Unexpected saved priority {saved}')
    return interrupt,repeat


def check_extended(batch,expected,observations,ram):
    if 37 in batch['sends'] or 38 in batch['sends']:
        cmd,rank = expected
        mask = 15 if cmd in (0xf0,0xf2) else 1 << (cmd-0xf3)
        stops = [(v,pre,post) for _,pc,v,pre,post,_,_ in observations if pc=='05CC']
        if len(stops)!=1 or stops[0][0]!=mask*8:
            raise ValueError(f'Unexpected cancellation mask: {stops}')
        _,before,after = stops[0]
        if after != before & ~mask or (37 in batch['sends'] and cmd!=0xf0 and before!=15):
            raise ValueError(f'Unexpected cancellation transition: {stops}')
        # A non-target voice may end between the saved poll and its later replacement.
        for voice,events in enumerate(effect_commands(observations,require_busy=False)):
            base = 0xd440+16*voice
            active = [v for a,v in ram if a==base+1]
            saved = [v for a,v in ram if a==base+4]
            if mask & (1<<voice):
                pos = events.index('05CC')
                cleared = cmd <= 0xf4
                accepted = cleared or rank==3
                if not pos or events[:pos]!=[5]*pos or events[pos+1:]!=([6] if accepted else []):
                    raise ValueError(f'Unexpected post-stop starts: {events}')
                priorities = [3]*pos + ([0] if cleared else []) + ([rank,0] if accepted else [])
                if active!=priorities or saved!=([3,0] if accepted else [3]):
                    raise ValueError(f'Unexpected post-stop priorities: {active}, {saved}')
            elif rank==1:
                if len(events)<4 or set(events)!={5}:
                    raise ValueError('Unrelated loop interrupted')
            else:
                prior = events[:-2] if events[-2:-1]==['06BD'] else events[:-1]
                if events[-1:]!=[6] or set(prior)!={5}:
                    raise ValueError(f'Unexpected equal-priority replacement: {events}')
        return

    prefix,repeat,stops = expected
    for voice,events in enumerate(effect_commands(observations)):
        start = [prefix[0]]
        for i,phrase in enumerate(prefix[1:]):
            if i < stops:
                start.append('06BD')
            start.append(phrase)
        tail = events[len(start):]
        if events[:len(start)]!=start or (repeat and len(tail)<2) or any(p!=repeat for p in tail):
            raise ValueError(f'Unexpected effect order: {events}')
        base = 0xd440+16*voice
        active = [v for a,v in ram if a==base+1]
        saved = [v for a,v in ram if a==base+4]
        def priority(phrase):
            return batch['patch'][0x228a+4*(phrase-5)+3]
        ranks = [priority(p) for p in prefix+tail]
        if not repeat:
            ranks.append(0)
        if active!=ranks or (saved or [0])[-1]!=(priority(repeat) if repeat else 0):
            raise ValueError(f'Unexpected priority history: {active}, {saved}')


def extended_sweep(root):
    for name,batch,expected in extended_cases():
        writes,obs,ram = run(root,'sf2ce',0x25,batch)
        control,_,control_ram = run(root,'sf2ce',0x25,dict(batch,observe=False))
        if writes != control or ram != control_ram:
            raise ValueError('Status taps changed effect behavior')
        check_extended(batch,expected,obs,ram)
        replay_busy(batch['lengths'],writes,obs)
        print(name,'writes',len(writes),flush=True)


def priority_sweep(root):
    for first in (0x80,0x81):
        for second in (0x80,0x81):
            for priority in (1,3,5):
                batch = priority_case(first,second,priority)
                writes,obs,ram = run(root,'sf2ce',0x25,batch)
                interrupt,repeat = check_priority(first,second,priority,obs,ram)
                control,_,control_ram = run(root,'sf2ce',0x25,dict(batch,observe=False))
                if writes != control or ram != control_ram:
                    raise ValueError('Status taps changed effect behavior')
                replay_busy(batch['lengths'],writes,obs)
                print(hex(first),hex(second),priority,'interrupt',interrupt,
                      'repeat',repeat,'writes',len(writes),flush=True)


def busy_sweep(root, batches):
    for batch in batches:
        early = batch['early']
        args = root, '1941' if early else 'sf2ce', 0x40 if early else 1
        for lengths in ([2,32,256,2048],[2048,256,32,2]):
            case = dict(batch,lengths=lengths,observe=True)
            writes, observations = run(*args,case)
            control,_ = run(*args,dict(case,observe=False))
            if writes != control:
                raise ValueError('Status taps changed OKI command timing or bytes')
            counts = verify_busy(batch,observations)
            differences, clocks, gaps = replay_busy(lengths,writes,observations)
            print(args[1],batch['name'],lengths,len(writes),counts,'(target, mask) deltas low/high',differences,clocks,'retry us',gaps,flush=True)


def check_bus(log, batch):
    early = batch['early']
    marker = ('00E3','D01C') if early else ('00CA','D047')
    update, register = -1, None
    actual = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, _, _, pc, kind, port, raw = line.split()
        if kind != 'W':
            continue
        value = int(raw,16)
        if (pc,port) == marker:
            update += 1
        if port == 'F000':
            register = value
        if not 1 <= update <= batch['end']:
            continue
        if port == 'F002':
            actual.append([update,0xf002,value])
        if port == 'F001' and (register == 8 or 0x28 <= register <= 0x37 or 0x60 <= register <= 0x7f):
            actual.append([update,register,value])
    expected = batch['expected']
    if actual != expected:
        i = next((i for i,(a,b) in enumerate(zip(actual,expected)) if a != b),min(len(actual),len(expected)))
        raise ValueError(f"{batch['name']} write {i}: {actual[i:i+4]} vs {expected[i:i+4]}")
    oki = sum(port == 0xf002 for _,port,_ in actual)
    print('1941' if early else 'sf2ce',batch['name'],len(actual)-oki,'YM',oki,'OKI ordered writes matched',flush=True)


def check_gates(log, batch):
    early = batch['early']
    base, gate_pc, wait_pc = (0xd280, '056E', '0588') if early else (0xd300, '0741', '075B')
    phase, reset_pc, tempo_pc = (0xd01b, '0903', '08FF') if early else (0xd046, '0D8F', '0D8B')
    # The first OKI slot may execute before FM1 decrements its wait.
    # Count the global integer increment stores, starting with update zero.
    update_pc = '00E3' if early else '00CA'
    update = -1
    tempo_writes = []
    ends = batch.get('endUpdates', [batch['updates']]*8)
    bus = []
    tick = [0]*8
    events = [[] for _ in tick]
    targets = [[] for _ in tick]
    pitch_keys = [[] for _ in tick]
    gate_stores = [[] for _ in tick]
    pending = [None]*8
    waits = []
    vectors = 0
    register = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, kind, port, raw = line.split()
        value = int(raw,16)
        if kind == 'V' and pc == '0038':
            vectors += 1
        if kind != 'W':
            continue
        address = int(port,16)
        if pc == update_pc and address == phase+1:
            update += 1
        if pc == tempo_pc and address in (phase+2,phase+3):
            tempo_writes.append((update,address-phase,value))
        if pc == reset_pc and address == phase:
            tempo_writes.append((update,0,value))
        ch, offset = divmod(address-base,32)
        if 0 <= ch < 8 and offset == (5 if early else 4):
            gate_stores[ch].append(value)
        if 0 <= ch < 8 and pc == ('067A' if early else '0880') and offset == (14 if early else 13):
            targets[ch].append(value)
        if 0 <= ch < 8 and pc == gate_pc and offset == (6 if early else 5):
            pending[ch] = (tick[ch]+1, value)
        if 0 <= ch < 8 and pc == wait_pc and offset == (4 if early else 3):
            tick[ch] += 1
            pending[ch] = None
            if ch == 0:
                waits.append((vectors, int(sec)*10**18 + int(frac)))
        if 'bus' in batch and port == 'F001' and register not in (16,17,18,20):
            bus.append([update,register,value])
        if port == 'F000':
            register = value
        elif port == 'F001' and register == 8:
            ch = value & 7
            if pending[ch] and pending[ch][1] not in (0,255,254):
                raise ValueError('Key write at unexpected gate value')
            when = pending[ch][0] if pending[ch] else tick[ch]
            events[ch].append([when,value])
            pitch_keys[ch].append([when,register,value])
        elif port == 'F001' and register is not None and (
                (batch.get('tieLevels') and register >= 32) or
                40 <= register < 56 or (batch.get('pitchLevels') and 96 <= register < 128)):
            ch = register & 7
            pitch_keys[ch].append([tick[ch],register,value])
    if 'gateStores' in batch and gate_stores != [batch['gateStores']]*8:
        raise ValueError(f'Unexpected FM gate factor writes {gate_stores}')
    if batch.get('tempoWrites'):
        expected_writes = [(update,offset,value) for update,tempo in batch['tempoWrites']
                           for offset,value in [(2,tempo & 255),(3,tempo >> 8),(0,0)]]
        if tempo_writes != expected_writes:
            raise ValueError(f'Unexpected tempo or phase writes {tempo_writes}')
    for ch, expected in enumerate(batch['expected']):
        actual = events[ch][2:-2] if early else events[ch][2:]
        if events[ch][:2] != [[0,120+ch],[0,ch]] or (early and events[ch][-2:] != [[ends[ch],120+ch],[ends[ch],ch]]):
            raise ValueError(f'Unexpected initialization or cleanup key writes {events[ch]} ticks {tick}')
        if actual != expected:
            raise ValueError(f'FM{ch+1} {actual} vs {expected}, ticks {tick}')
        if 'targets' in batch and targets[ch] != batch['targets'][ch]:
            raise ValueError(f"FM{ch+1} pitch targets {targets[ch]} vs {batch['targets'][ch]}")
        if 'pitchKeys' in batch:
            def reset_writes(update):
                levels = [[update,96+ch+8*i,127] for i in range(4)] if batch.get('pitchLevels') else []
                if batch.get('tieLevels'):
                    for base_reg, value in ((128,0),(160,0),(192,0),(224,255)):
                        levels.extend([update,base_reg+ch+8*i,value] for i in range(4))
                return levels + [[update,8,120+ch],[update,8,ch]]
            wanted = reset_writes(0) + batch['pitchKeys'][ch]
            if early:
                wanted.extend(reset_writes(ends[ch]))
            seen = pitch_keys[ch]
            if seen != wanted:
                i = next((i for i,(a,b) in enumerate(zip(seen,wanted)) if a != b),min(len(seen),len(wanted)))
                raise ValueError(f"{batch['name']} FM{ch+1} pitch/key/TL write {i}: {seen[i:i+4]} vs {wanted[i:i+4]}")
    if 'bus' in batch:
        actual = bus[176:]  # skip chip initialization, retain track END writes
        expected = batch['bus']
        if actual != expected:
            i = next((i for i,(a,b) in enumerate(zip(actual,expected)) if a != b),min(len(actual),len(expected)))
            raise ValueError(f"FM bus write {i}: {actual[i:i+3]} vs {expected[i:i+3]}")
    if tick != ends or not vectors:
        raise ValueError('Incomplete tick or vector capture')
    counts = [b[0]-a[0] for a,b in zip(waits,waits[1:])]
    delays = [(b[1]-a[1])/1e15 for a,b in zip(waits,waits[1:])]
    print('1941' if early else 'sf2ce', batch['name'], sum(map(len,batch['expected'])),
          'matched key writes, vectors/tick',min(counts),max(counts),
          'interval ms (min, mean, max)',*(round(v,3) for v in (min(delays),sum(delays)/len(delays),max(delays))), flush=True)


def check_pitch(log, batch):
    events = [[] for _ in range(8)]
    register = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, access, port, raw = line.split()
        if access != 'W':
            continue
        value = int(raw,16)
        if port == 'F000':
            register = value
        elif port == 'F001' and register is not None and (register == 8 or 40 <= register < 56):
            ch = (value if register==8 else register) & 7
            events[ch].append([round(float(sec+'.'+frac)*1000,2),register,value])
    for ch, channel in enumerate(events):
        actual = [[r,v] for _,r,v in channel if r!=8 or v&120]
        # One initialization key-on. 1941 also keys on silent slots at END.
        actual = actual[1:-1] if batch['early'] else actual[1:]
        expected = batch['expected'][ch]
        if actual != expected:
            raise ValueError(f"{batch['name']} FM{ch+1} observed {actual} expected {expected}")
    print('Matched pitch and attacks', '1941' if batch['early'] else 'sf2ce',
          batch['name'], sum(map(len, batch['expected'])), flush=True)


def check_loop200(log, trial):
    """Follow 1941's four status polls. Keep chip end prediction independent."""
    bit = 1 << (trial['voice']-1)
    scale = 10**18
    end = None
    index = reads = restarts = interruptions = 0
    pending = list(zip(('036A','079D','07A1'), trial['expected'], strict=True))
    mismatch = []
    poll = select = None
    interrupted = False

    def cycles(delta):
        return (delta*3579545 + scale//2)//scale

    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        time = int(sec)*scale + int(frac)
        value = int(data,16)
        if (pc,access,port) == ('0055','R','F008'):
            if end is not None and index != 4:
                raise ValueError('Incomplete slot scan')
            index = 0
        if (pc,access,port) == ('003E','R','F001') and value & 1 and poll is not None:
            interrupted = True
        if port != 'F002':
            continue
        tick = time*7575//scale
        if access == 'R':
            if pc != '077B' or (end is not None and pending):
                raise ValueError('Unexpected status poll or missed restart')
            index += 1
            reads += 1
            if index > 4:
                raise ValueError('Unexpected fifth poll')
            predicted = bit if end is not None and tick < end else 0
            if predicted != value & 15:
                mismatch.append((time,predicted,value & 15))
            # First scan triggers directly in place of the target read.
            if end is not None and index == trial['voice'] and not value & bit:
                poll = time
                pending = list(zip(('079D','07A1'),trial['repeat'],strict=True))
            continue
        if not pending or pending.pop(0) != (pc,value):
            raise ValueError(f'Unexpected loop write {pc} {value}')
        if pc == '079D':
            select = time
            if poll is not None:
                if cycles(time-poll) != (738 if interrupted else 183):
                    raise ValueError('Unexpected status-to-select timing')
                interruptions += int(interrupted)
                restarts += 1
        if pc == '07A1':
            if cycles(time-select) != 17:
                raise ValueError('Unexpected select-to-trigger timing')
            if end is None:
                if index != trial['voice']-1:
                    raise ValueError('Wrong initial slot')
                index += 1
            end = tick + 2*trial['lengths'][0]
            poll = None
            interrupted = False
    if pending or restarts < 2:
        raise ValueError('Incomplete loop capture')
    return reads,restarts,interruptions,mismatch


def check_concurrent200(log, trial, stats=None):
    """Check complete scans after all requested loops have started."""
    voices = trial['voices']
    pairs = {v: trial['repeat'][2*i:2*i+2] for i,v in enumerate(sorted(voices))}
    starts, counts = set(), dict.fromkeys(voices, 0)
    free = set(range(1,5)) - set(voices)
    stops = {8 << (v-1) for v in free}
    phrases = {0x84+v:v for v in free}
    music = dict.fromkeys(free,0)
    selected = None
    ready = False
    index = reads = before = between = attacks = 0
    pending = []
    irq = 0
    register = None
    keys = [0]*8
    triggered = {}
    scale = 10**18
    measuring = False
    last = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _,sec,frac,pc,access,port,data = line.split()
        value = int(data,16)
        time = int(sec)*10**18 + int(frac)
        # Common 0.7 <= t < 3.3 s window inside both music performances.
        window = stats is not None and 7*scale <= time*10 < 33*scale
        if access == 'W' and port == 'F000':
            register = value
        if window and access == 'W' and port == 'F001' and register == 8 and value & 0x78:
            keys[value & 7] += 1
        if not trial.get('fm') and (pc,access,port) == ('0055','R','F008'):
            if ready and (index != 4 or pending):
                raise ValueError('Incomplete concurrent scan')
            ready = starts == set(voices)
            index = 0
        if not ready:
            if (pc,access,port) == ('07A1','W','F002'):
                voice = (value >> 4).bit_length()
                starts.add(voice)
                triggered[voice] = time
                if trial.get("fm") and starts == set(voices):
                    ready = True
                    index = voice
            continue
        if pending and (pc,access,port) == ('003E','R','F001'):
            irq = value & 3
        if port != 'F002':
            continue
        if pending:
            target,byte,delay = pending.pop(0)
            if (pc,access,value) != (target,'W',byte):
                raise ValueError('Missing or reordered loop command')
            cycles = ((time-last)*3579545 + 5*10**17)//10**18
            if irq == 3 or cycles != delay + (0,555,429)[irq]:
                raise ValueError(f'Unexpected {pc} delay: {cycles}')
            if pending:
                before += bool(irq)
            else:
                between += bool(irq)
                triggered[index] = time
                counts[index] += 1
            if measuring and irq:
                stats['irq_a' if irq == 1 else 'irq_b'] += 1
            last,irq = time,0
        elif selected is not None:
            if (pc,access,value) != ('0800','W',(16 << (selected-1)) | 2):
                raise ValueError('Wrong music trigger')
            attacks += 1
            music[selected] += 1
            selected = None
        elif (pc,access) == ('077B','R'):
            # Timer B can interrupt a scan. Its command read is not a slot boundary.
            if index == 4 and not trial.get('fm'):
                raise ValueError('Unexpected fifth poll')
            index = index % 4 + 1
            reads += 1
            if window:
                stats['reads'] += 1
            if index in pairs and not value & (1 << (index-1)):
                select,trigger = pairs[index]
                pending = [('079D',select,183),('07A1',trigger,17)]
                last = time
                measuring = window
                if measuring:
                    end_tick = triggered[index]*7575//scale + 2*trial['lengths'][0]
                    wait = time - (end_tick*scale + 7574)//7575
                    stats['waits'].append(wait)
                    stats['short'] += wait < 0
        elif (pc,access) == ('07F7','W') and value in phrases:
            selected = phrases[value]
        elif (pc,access) == ('088C','W') and value in stops:
            continue
        else:
            raise ValueError(f'Unexpected concurrent bus event at {pc}')
    # One of the 60 notes was played before the effects were sent.
    if pending or selected is not None or index != 4 or min(counts.values()) < 2 or any(n != 59 for n in music.values()):
        raise ValueError('Incomplete concurrent playback')
    if stats is not None and any((n < 50 if trial['fm'] else n != 0) for n in keys):
        raise ValueError(f"Unexpected YM2151 key-on counts: {keys}")
    return reads,sum(counts.values()),before,between,attacks


def verify_fm_load200(root):
    from statistics import median
    for fm in (False,True):
        args = ['node',scripts/'cps1_oki_effects200_probe.mjs','--concurrent']
        trials = json.loads(subprocess.check_output(args + (['--fm8'] if fm else [])))
        for length in (11,200):
            stats = dict(waits=[],reads=0,short=0,irq_a=0,irq_b=0)
            for trial in trials:
                if trial['lengths'][0] != length:
                    continue
                log = run(root,'1941',64,dict(trial,okiControls=True))
                check_concurrent200(log,trial,stats)
            waits = sorted(stats.pop('waits'))
            print('FM8' if fm else 'control',length,stats,'restarts',len(waits),
                  'wait us median/p95/max',*[round(x/1e12,2) for x in
                  (median(waits),waits[(95*len(waits)-1)//100],max(waits))],flush=True)


def verify_concurrent200(root):
    trials = json.loads(subprocess.check_output(['node', scripts/'cps1_oki_effects200_probe.mjs','--concurrent']))
    totals = [0]*5
    for trial in trials:
        log = run(root,'1941',64,dict(trial,okiControls=True))
        counts = check_concurrent200(log,trial)
        totals = [a+b for a,b in zip(totals,counts)]
        print(trial['name'],counts,flush=True)
    print('Reads, restarts, IRQ before select, IRQ between bytes, music attacks:',totals)


def verify_loop200(root):
    trials = json.loads(subprocess.check_output(['node', scripts/'cps1_oki_effects200_probe.mjs','--timing']))
    totals = [0]*4
    for trial in trials:
        log = run(root,'1941',37,dict(trial,okiControls=True))
        reads,restarts,interruptions,mismatch = check_loop200(log,trial)
        counts = [reads,restarts,interruptions,len(mismatch)]
        totals = [a+b for a,b in zip(totals,counts)]
        print(trial['name'],counts,'clock differences',mismatch[:3],flush=True)
    print('Reads, restarts, interrupted restarts, predicted status differences:',totals)


def verify_effects200(root):
    trials = json.loads(subprocess.check_output(['node', scripts/'cps1_oki_effects200_probe.mjs']))
    for trial in trials:
        log = run(root, '1941', 37, dict(trial,okiControls=True))
        actual = [int(line.split()[-1],16) for line in log.splitlines()
                  if line.startswith('CPS1BUS ') and ' W F002 ' in line]
        expected, repeat = trial['expected'], trial['repeat']
        if repeat:
            # Fit whole restarts to the capture window. Check the complete
            # stream, without claiming that worklet reports match IRQ timing.
            cycles = (len(actual)-len(expected)) // len(repeat)
            if cycles < 2:
                raise ValueError(f"{trial['name']}: missing loop restarts")
            expected = expected + repeat*cycles
        if actual != expected:
            raise ValueError(f"{trial['name']}: {actual[:32]} vs {expected[:32]}")
        print(trial['name'], len(actual), 'OKI bytes matched', flush=True)


def interrupted_returns200(log, trial):
    """Predict idle polls from observed 1941 trigger times and scan cadence."""
    voice = trial['voice']
    bit = 1 << (voice-1)
    update, index, end = -1, 0, None
    returns = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, access, port, raw = line.split()
        if (pc,access,port) == ('00E3','W','D01C'):
            update += 1
            if update >= 103:
                break
        if (pc,access,port) == ('0055','R','F008'):
            index = 0
        if update < 7 or port != 'F002':
            continue
        tick = (int(sec)*10**18+int(frac))*7575//10**18
        value = int(raw,16)
        if (pc,access) == ('077B','R'):
            index += 1
            if index == voice and end is not None:
                if (tick < end) != bool(value & bit):
                    raise ValueError(f'Unexpected V{voice} status at sample tick {tick}')
                if tick >= end:
                    returns.append(update)
                    end = None
        if (pc,access) == ('07A1','W') and value >> 4 == bit:
            if end is not None:
                raise ValueError('Restart before predicted idle poll')
            length = trial['interruptBytes'] if update == 7 else trial['lengths'][4]
            end = tick + 2*length
    if len(returns) != 3:
        raise ValueError(f'Unexpected 1941 loop returns {returns}')
    return returns


def check_retry_stop(log, phase, count=1, index=0):
    """Measure the host write independently of the driver's first latch read."""
    events = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, value = line.split()
        if (op,port) == ('W','F002') or (op,port,value) in (
                ('SEND','800180','F2'), ('R','F008','F2')):
            events.append((pc,int(sec)*10**18+int(frac)))
            if op == 'R':
                break
    pc, offset = {'complete':('0165',90),'first':('0139',31),'middle':('0179',361),'last':('019B',538)}[phase]
    window = events[-(4*count+2):]
    path = ['06DB','06E1','06F6','06FB']*count
    path.insert(4*index+(4 if phase=='complete' else 2),pc)
    if [row[0] for row in window] != path+['0044']:
        raise ValueError(f'Unexpected SF2CE retry order {window}')
    window = window[4*index:]
    clocks = [round((t-window[1][1])*3579545/10**18) for _,t in window]
    if phase == 'complete':
        if index != count-1 or clocks[3]!=719 or clocks[4]-clocks[3]!=offset or clocks[5]<=clocks[4]:
            raise ValueError(f'Unexpected SF2CE post-retry timing {clocks}')
        return
    if clocks[2] != offset or clocks[4] != 719 or not clocks[2] < clocks[3] < 719 < clocks[-1]:
        raise ValueError(f'Unexpected SF2CE retry timing {clocks}')


def check_stop_load(log, trial):
    """Compare the worklet timing model relative to the observed idle scan."""
    poll = retry = None
    starts = []
    sent = False
    phase = trial.get('stopPhase')
    reads = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, raw = line.split()
        stamp = int(sec)*10**18+int(frac)
        if (op,port,raw) == ('SEND','800180','F2'):
            sent = True
            request = stamp
        if (pc,op,port) == ('0044','R','F008') and poll is not None:
            reads.append((stamp,raw))
        if port != 'F002':
            continue
        if (pc,op) == ('05D9','R') and not sent:
            reads.clear()
            busy = int(raw,16) & 15
            poll = stamp
            starts.clear()
        elif pc in ('06E1','06FB') and op == 'W' and poll is not None:
            starts.append(stamp)
            if pc == '06FB' and (sent or phase in ('complete','preLatch','postLatch')):
                retry = stamp
        elif (pc,op) == ('05CC','W') and retry is not None:
            def clocks(delta):
                return round(delta*3579545/10**18)
            if phase in ('preLatch','postLatch'):
                late = phase == 'postLatch'
                if (not sent or len(reads)!=1+late or reads[-1][1]!='F2'
                        or (late and reads[0][1]=='F2')
                        or clocks(request-reads[0][0]) != (40 if late else -59)
                        or not 13849 <= clocks(reads[0][0]-poll) <= 13891):
                    raise ValueError('Unexpected SF2CE latch boundary')
            predicted = trial['timing']
            error = clocks(stamp-poll)-predicted['pollToStop']
            # One 42-clock idle pass covers the measured scan alignment.
            if trial.get('joint'):
                idle = sum(1 << (v-1) for v in trial['returning'])
                if busy != (15 ^ idle):
                    raise ValueError(f'Unexpected OKI busy mask {busy:X} for returning {trial["returning"]}')
                if [clocks(t-poll) for t in starts] != [n for pair in predicted['pairs'] for n in pair]:
                    raise ValueError(f'Unexpected joint restart times {[clocks(t-poll) for t in starts]}')
            elif clocks(retry-poll) != predicted['pollToRetry']:
                raise ValueError('Unexpected single retry timing')
            if abs(error)>42:
                raise ValueError(f'Unexpected SF2CE poll, retry or stop timing ({error} clocks)')
            return clocks(stamp-retry), error
    raise ValueError('Missing SF2CE group stop')


def check_oki_track_end(log, trial):
    early = trial['early']
    marker = ('00E3','D01C') if early else ('00CA','D047')
    voices = trial.get('voices', [trial['voice']])
    owners = {addr: [] for addr in (range(0xd084,0xd088) if early else [0xd050])}
    interrupt = trial.get('interruptBytes')
    restart = {400:14,440:15,700:19}.get(interrupt)
    def effect_index(i):
        return i+2 if trial.get('loadStop') and i>=2 else i
    pending = trial.get('stopPending', False)
    phase = trial.get('stopPhase','before')
    if phase in ('preLatch','postLatch'):
        check_stop_load(log, trial)
        phase = 'retry'
    elif phase in ('first','middle','last','complete'):
        check_retry_stop(log, phase, len(trial["returning"]) if trial.get("joint") else 1, trial.get("stopIndex",0))
        if trial.get('loadStop'):
            check_stop_load(log, trial)
        # Same update and restored priority as 'late', one callback earlier.
        phase = 'retry'
    stop_update = {'retry':restart,'before':13,'marker':14,'late':14,'after':15}[phase] if pending else 103
    first_stop_read = None
    saved = {}
    if pending:
        # The saved loop has its own priority, sample-select and trigger bytes.
        for i, voice in enumerate(voices):
            base = 0xd08f+voice if early else 0xd444+16*(voice-1)
            for field, value in enumerate((8 if early else 1, 0x85+effect_index(i), 16<<(voice-1))):
                addr = base+field*(4 if early else 1)
                owners[addr] = []
                saved[addr] = [[4+effect_index(i),value],[stop_update,0]]
    priority = 0xd083+trial['voice'] if early else 0xd441+16*(trial['voice']-1)
    if interrupt:
        owners[priority] = []
    fetch = '0B36' if early else '0579'
    update = -1
    observed, ends, status = [], [], {}
    for line in log.splitlines():
        if line.startswith('OKISTATUS '):
            _, frame, value = line.split()
            status[int(frame)] = int(value) & 15
        elif line.startswith('FETCH '):
            _, pc, address, *_ = line.split()
            if pc == fetch and int(address,16) in trial['endPC']:
                ends.append((trial['endPC'].index(int(address,16)), update))
        elif line.startswith('CPS1BUS '):
            _, _, _, pc, op, port, raw = line.split()
            if pending and update >= 7 and first_stop_read is None and (op,port,raw) == ('R','F008','F2'):
                first_stop_read = (update,len(observed))
            if op != 'W':
                continue
            if (pc,port) == marker:
                update += 1
            if update < 0:
                continue
            value = int(raw,16)
            if port == 'F002':
                observed.append([update,value])
            changes = owners.get(int(port,16))
            if changes is not None and value != (changes[-1][1] if changes else 0):
                changes.append([update,value])
    if sorted(ends) != list(enumerate(trial['ends'])):
        raise ValueError(f'Unexpected END fetches {ends}')
    commands = trial['expected']
    if interrupt and early and not pending:
        # The return pair can straddle different update numbers across scans.
        commands = [row.copy() for row in commands]
        select = [i for i,(u,b) in enumerate(commands) if u > 7 and b == 0x85]
        for i,u in zip(select,interrupted_returns200(log,trial),strict=True):
            commands[i][0] = commands[i+1][0] = u
    if observed != commands:
        raise ValueError(f'Unexpected OKI commands {observed}')
    looping = trial.get('looping', False)
    bit = 0
    expected = {addr: [] for addr in owners}
    if trial['effect']:
        for i, voice in enumerate(voices):
            bit |= 1 << (voice-1)
            address = 0xd083+voice if early else 0xd050
            expected[address].append([4+effect_index(i),8 if early else bit])
        for changes in expected.values():
            if changes:
                changes.append([stop_update if looping else 38,0])
    if interrupt:
        initial = 8 if early else 1
        expected[priority] = [[4,initial],[7,10]]
        if not pending or phase in ('retry','late','after'):
            expected[priority].append([restart,initial])
        expected[priority].append([stop_update,0])
    expected.update(saved)
    if owners != expected:
        raise ValueError(f'Unexpected effect ownership {owners}, expected {expected}')
    if pending:
        # First latch read must follow any restart and precede all stop bytes.
        stop_bytes = len(voices) if early else 1
        if first_stop_read != (stop_update,len(commands)-stop_bytes):
            raise ValueError(f'Unexpected stop latch timing {first_stop_read}')
        idle_frame = {'retry':restart+31,'before':45,'marker':45,'late':46,'after':47}[phase]
        if trial.get('stopPhase')=='postLatch':
            idle_frame = 46
        for frames, mask in [(range(42,idle_frame),15), (range(idle_frame,67),15 ^ bit), (range(67,161),0)]:
            if any(status.get(f) != mask for f in frames):
                raise ValueError(f'Unexpected interrupted tail {status}')
        return len(observed)
    # Score ends by update 21. The four 2048-byte one-shots must all
    # still be active afterwards. Only looping effects survive to frame 80.
    if any(status.get(f) != 15 for f in range(55,61)) or any(status.get(f) != (bit if looping else 0) for f in range(80,96)):
        raise ValueError(f'Unexpected OKI tail {status}')
    if looping and any(status.get(f) != (bit if f < 131 else 0) for f in range(115,161)):
        raise ValueError(f'Unexpected OKI tail {status}')
    return len(observed)


def verify_oki_track_end(root, mode):
    args = ['node', scripts/'cps1_oki_end_probe.mjs']
    if mode == '--oki-stop-latch':
        args.append('--stop-latch')
    elif mode == '--oki-stop-complete':
        args.append('--stop-complete')
    elif mode == '--oki-stop-mixed':
        args.append('--stop-mixed')
    elif mode == '--oki-stop-joint':
        args.append('--stop-joint')
    elif mode == '--oki-stop-load':
        args.append('--stop-load')
    elif mode == '--oki-stop-retry':
        args.append('--stop-retry')
    elif mode == '--oki-stop-boundary':
        args.append('--stop-boundary')
    elif mode == '--oki-stop-pending':
        args.append('--stop-pending')
    elif mode == '--oki-interrupt-end':
        args.append('--interrupt-effects')
    elif mode == '--oki-multi-end':
        args.append('--multi-effects')
    elif mode == '--oki-loop-end':
        args.append('--loop-effects')
    trials = json.loads(subprocess.check_output(args))
    for trial in trials:
        early = trial['early']
        game = '1941' if early else 'sf2ce'
        batch = dict(patch=trial['patch'], lengths=trial['lengths'], okiControls=True,
                     sampleStatus=True, tieEffect=trial['effect'], tailStop=trial['looping'],
                     loadStop=trial['loadStop'], stopIndex=trial.get('stopIndex',0),
                     stopDuringRetry=trial['stopPhase'] if mode in ('--oki-stop-retry','--oki-stop-load','--oki-stop-joint','--oki-stop-mixed','--oki-stop-complete','--oki-stop-latch') else None,
                     stopAtMarker=trial['stopPhase']=='marker',
                     stopFrame={'before':44,'late':45,'after':46}.get(trial['stopPhase']) if trial['stopPending'] else 130,
                     effectCount=len(trial['voices']), interruptEffect=trial['interruptBytes'])
        log = run(root, game, 64 if early else 1, batch)
        count = check_oki_track_end(log, trial)
        if trial.get('loadStop'):
            delay, error = check_stop_load(log, trial)
            print('SF2CE', trial['voices'], 'returning', trial['returning'], 'stop index', trial.get('stopIndex',0), trial['interruptBytes'], 'bytes, retry to stop',
                  delay, 'clocks, observed minus predicted', error, flush=True)
            continue
        print(game, trial['ends'], 'tie', trial['tie'], 'effects', trial['voices'] if trial['effect'] else [],
              count, 'commands and tail matched', flush=True)


def verify_oki_ties(root):
    for trial in json.loads(subprocess.check_output(['node', scripts/'cps1_oki_tie_probe.mjs'])):
        early, v = trial['early'], trial['voice']-1
        game = '1941' if early else 'sf2ce'
        marker = ('00E3','D01C') if early else ('00CA','D047')
        registers = [0xd383+32*i if early else 0xd482+16*i for i in range(4)]
        owner = 0xd084+v if early else 0xd050
        log = run(root, game, 64 if early else 1, dict(trial,okiControls=True,tieEffect=True))
        update, state = -1, [0]*4
        observed, changes, flags = [], [], []
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _, _, _, pc, op, port, raw = line.split()
            if op != 'W':
                continue
            if (pc,port) == marker:
                if update >= 0:
                    flags.append(state.copy())
                update += 1
                if update > trial['end']:
                    break
            address, value = int(port,16), int(raw,16)
            if address in registers:
                state[registers.index(address)] = value
            if update >= 0 and port == 'F002':
                observed.append([update,value])
            if update >= 0 and address == owner and value != (changes[-1][1] if changes else 0):
                changes.append([update,value])
        label = f"{game} V{v+1} {trial['length']} bytes tie={trial['tied']}"
        owners = [[4,8 if early else 1<<v],[trial['release'],0]]
        for key,actual,expected in [('owner',changes,owners),('flags',flags,trial['flags']),('commands',observed,trial['expected'])]:
            if actual != expected:
                i = next((i for i,(a,b) in enumerate(zip(actual,expected)) if a != b),min(len(actual),len(expected)))
                raise ValueError(f'{label} {key} {i}: {actual[i:i+6]} vs {expected[i:i+6]}')
        print(label,len(observed),'commands matched',flush=True)


def verify_oki_controls(root):
    trials = json.loads(subprocess.check_output(['node', scripts/'cps1_oki_controls_probe.mjs']))
    for trial in trials:
        early, mode = trial['early'], trial['mode']
        game = '1941' if early else 'sf2ce'
        marker = ('00E3', 'D01C') if early else ('00CA', 'D047')
        offsets = [3,5,7,8,9,13,18] if early else [2]
        records = [[(0xd380+32*i if early else 0xd480+16*i)+offset for offset in offsets]
                   for i in range(4)]
        log = run(root, game, 64 if early else 1, dict(trial, okiControls=True))
        update, reg, state = -1, None, dict.fromkeys(sum(records, []), 0)
        actual, snapshots = [], []
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _, _, _, pc, op, port, raw = line.split()
            if op != 'W':
                continue
            address, value = int(port,16), int(raw,16)
            if (pc,port) == marker:
                if update >= 0:
                    snapshots.append([[state[a] for a in record] for record in records])
                update += 1
                if update > trial['end']:
                    break
            if address in state:
                state[address] = value
            if port == 'F000':
                reg = value
            if update > 0 and port == 'F001' and reg not in (16,17,18,20):
                actual.append([update,reg,value])
            if update >= 0 and port == 'F002':
                actual.append([update,address,value])
        for name, rows, expected in [('bus',actual,trial['expected']),('flags',snapshots,trial['flags'])]:
            if rows != expected:
                i = next((i for i,(a,b) in enumerate(zip(rows,expected)) if a != b),min(len(rows),len(expected)))
                raise ValueError(f'{game} {mode} {name} {i}: {rows[i:i+4]} vs {expected[i:i+4]}')
        print(game, mode, len(actual), 'matched writes,', len(snapshots), 'flag snapshots', flush=True)


def check_edge_lfo(log, trial):
    """Validate elapsed OKI ticks independently of Stop writes and reset timing."""
    starts = []
    poll = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS ') or ' F002 ' not in line:
            continue
        _, sec, frac, pc, op, _, value = line.split()
        tick = (int(sec)*10**18 + int(frac))*7575//10**18
        if (pc, op) == ('05D9', 'R') and len(starts) == 4:
            poll = tick, int(value, 16) & 15
        if (pc, op) == ('06E1', 'W'):
            if len(starts) == 4:
                break
            if int(value, 16) >> 4 != 1 << len(starts):
                raise ValueError('Unexpected first attack order')
            starts.append(tick)
    else:
        raise ValueError('Missing OKI retrigger')
    if poll is None:
        raise ValueError('Missing poll before OKI retrigger')
    elapsed = [poll[0] - t for t in starts]
    if elapsed != trial['edge']['pollTicks'] or poll[1] != trial['busyMask']:
        raise ValueError(f'Unexpected OKI boundary: {elapsed}, mask {poll[1]:#x}')
    return (poll[1] ^ trial['edge']['nominalMask']).bit_count()


def check_repeat_lfo(log, trial):
    """Check both cached polls, independently of command and pulse comparisons."""
    masks, poll_ticks, trigger_ticks = [], [], []
    starts = 0
    poll = None
    for line in log.splitlines():
        if not line.startswith('CPS1BUS ') or ' F002 ' not in line:
            continue
        _, sec, frac, pc, op, _, value = line.split()
        tick = (int(sec)*10**18 + int(frac))*7575//10**18
        if (pc, op) == ('05D9', 'R'):
            poll = int(value, 16) & 15
            poll_tick = tick
        if (pc, op) == ('06E1', 'W'):
            if int(value, 16) >> 4 != 1 << (starts % 4):
                raise ValueError('Unexpected OKI start order')
            if starts % 4 == 0:
                if poll is None:
                    raise ValueError('Missing status poll')
                poll_ticks.append(poll_tick)
                masks.append(poll)
                poll = None
            trigger_ticks.append(tick)
            starts += 1
    target = trial['busyMask']
    if 'priorMask' in trial and starts == 12:
        # The second attack can land earlier with fewer preceding Stops.
        # Compute its lifetime from the actual bus times, independently
        # of the JS timing estimate and the driver's returned status.
        target = sum(1 << i for i, length in enumerate(trial['lengths'])
                     if poll_ticks[2] - trigger_ticks[4+i] < 2*length)
    expected = [0, trial.get('priorMask', 0), target] if trial['boundaryAttack'] == 2 else [
        0, target, 15 if trial['delay'] == 4 else 0]
    if starts != 12 or masks != expected:
        raise ValueError(f'OKI repeated starts {starts}, polls {masks} vs {expected}')


def check_timer_edge_lfo(log, trial, threshold=13356):
    # Compare the timer register write to the trigger independently
    # of the Stop prediction and of the command ordering check.
    update = -1
    reg = poll = timer = trigger = None
    later = busy = None
    stopped = False
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, value = line.split()
        if (pc, op, port) == ('00CA', 'W', 'D047'):
            update += 1
        t = int(sec)*10**18 + int(frac)
        # The status read precedes the update marker.
        if (pc, op, port) == ('05D9', 'R', 'F002') and update == 17:
            poll = t
        if update == 29 and (pc, op, port) == ('05D9', 'R', 'F002'):
            later, busy = t, bool(int(value,16) & 4)
        if update == 30 and (pc, op, port) == ('06BD', 'W', 'F002'):
            stopped |= bool(int(value,16) & 32)
        if update != 18:
            continue
        if port == 'F000' and op == 'W':
            reg = int(value, 16)
        if port == 'F001' and op == 'W' and reg == 20 and poll is not None and timer is None:
            timer = t
        if (pc, op, port) == ('06E1', 'W', 'F002') and int(value, 16) >> 4 == 4:
            trigger = t
    if None in (poll, timer, trigger):
        raise ValueError('Missing timer or OKI3 timestamp')
    base = 9424 + trial['work']
    elapsed = round((trigger-poll)*3579545/10**18)
    if (timer < trigger) != (threshold is not None and base >= threshold) or elapsed != base + 570*(timer < trigger):
        raise ValueError(f'Unexpected OKI3 service at {base}: {elapsed} clocks')
    if later is None:
        raise ValueError('Missing OKI3 status at update 30')
    nibbles = later*7575//10**18 - trigger*7575//10**18
    if busy != (nibbles < 2*trial['lengths'][2]) or stopped != busy:
        raise ValueError(f'Unexpected OKI3 Stop after {nibbles} nibbles')
    return elapsed, nibbles, stopped


def verify_timer_frames(root):
    # Characterize the reference only. The browser has no host video frame.
    trials = json.loads(subprocess.check_output(['node', scripts/'cps1_lfo_probe.mjs', '--timer-edge-lfo']))
    by_work = {}
    for trial in trials:
        by_work.setdefault(trial['work'], trial)
    for frame, threshold in enumerate([13358,13360,None,None,13360,None,None,None], 31):
        for base in range(13355,13362):
            trial = by_work[base-9424]
            batch = dict(patch=trial['patch'], fmTrace=True, lengths=trial['lengths'], songFrame=frame)
            log = run(root, 'sf2ce', 1, batch)
            elapsed, nibbles, stopped = check_timer_edge_lfo(log, trial, threshold)
            print(f'frame={frame} base={base} start={elapsed} nibbles={nibbles} stop={int(stopped)}', flush=True)


def check_rhythm_lfo(log, trial):
    """Check each voice against its own last start and the actual status read."""
    due = [[0, 6, 18] + [18 + sum(3 << (n-1) for n in rhythm[:k])
                          for k in range(1, len(rhythm))] for rhythm in trial['rhythm']]
    if 'tempoChange' in trial:
        tempo = trial['tempoChange']
        start = trial.get('changeTick', 42)
        def driver_update(tick):
            slow = min(24, max(0, tick-start))
            return tick-slow + (slow*256 + tempo-1)//tempo
        due = [[driver_update(t) for t in track] for track in due]
    update = -1
    poll = None
    previous = [None]*4
    origin = None
    observed = {}
    starts = []
    long_slide = trial.get('slide', {}).get('duration', 1) > 1
    timer_writes = 0
    register = None
    started = 0
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, value = line.split()
        if (pc, op, port) == ('00CA', 'W', 'D047'):
            update += 1
        if long_slide and op == 'W':
            if port == 'F000':
                register = int(value, 16)
            elif port == 'F001' and register == 20:
                timer_writes += 1
        if port != 'F002':
            continue
        tick = (int(sec)*10**18 + int(frac))*7575//10**18
        if (pc, op) == ('05D9', 'R'):
            poll = tick, int(value,16)
            poll_time = int(sec)*10**18 + int(frac)
            started = 0
        if (pc, op) == ('06E1', 'W'):
            bit = int(value,16) >> 4
            voice = bit.bit_length()-1
            if bit not in (1,2,4,8) or not due[voice] or due[voice].pop(0) != update or poll is None:
                raise ValueError(f'Unexpected OKI trigger at update {update}')
            if origin is None:
                origin = poll_time
            if update >= 21:
                observed[update] = round((poll_time-origin)*3579545/10**18)
            if long_slide and start <= update < driver_update(87):
                if update == driver_update(54):
                    if voice == 1:
                        timer_writes = 0
                    if voice == 2 and timer_writes != int(trial['slide']['duration'] == 2):
                        raise ValueError('Unexpected timer service between OKI2 and OKI3')
                elapsed = round((int(sec)*10**18 + int(frac)-poll_time)*3579545/10**18)
                starts.append([update, voice, elapsed])
            mid_slide = 'slide' in trial and not long_slide and update in (driver_update(51), driver_update(54))
            if 'tempoVoice' in trial and not long_slide and (mid_slide or update in (start, driver_update(start+24))):
                stops = (poll[1] & (started | bit)).bit_count()
                clocks = 1762 + 1515*voice + 930*started.bit_count() + 44*stops
                started |= bit
                if voice and update == start:
                    if start == 18:
                        clocks += 376 + 784*(2*voice-1) + (570 if voice == 3 else 0)
                        for ch in trial.get('group', (trial['fmWriter'], trial.get('secondWriter', 9))):
                            if ch <= 2*voice:
                                clocks += 894
                    elif 'slide' in trial:
                        slide = trial['slide']
                        down = slide['target'] == 8
                        if slide.get('redirect'):
                            clocks += 894 + (7872 if down else 7879)
                        else:
                            clocks += 894 + ((8740 if down else 8747) if slide['rate'] else (8010 if down else 8006))
                    elif start == 48:
                        clocks += 894 + (8006 if trial.get('secondWriter') == 'tie' else 8049 if trial.get('fmWriter') == 1 else 971)
                    else:
                        clocks += 376
                elif voice and 'fmWriter' in trial:
                    clocks += 376
                if mid_slide:
                    if voice and trial['slide'].get('redirect'):
                        clocks += 661 if trial['slide']['target'] == 8 else 682
                    elif voice and tempo == 224 and trial['slide']['rate'] == 32:
                        clocks += 682 if trial['slide']['target'] == 8 else 661
                    writer = []
                else:
                    writer = trial['tempoVoice'] if update == start else trial['restoreVoice']
                if isinstance(writer, list):
                    clocks += 904 * sum(bool(v) for v in writer[:voice+1])
                elif voice+1 >= writer:
                    clocks += 904
                # See the single-clock FM2 sweep in --timer-edge-lfo.
                if update == 18 and voice == 2 and clocks >= 13356:
                    clocks += 570
                elapsed = round((int(sec)*10**18 + int(frac)-poll_time)*3579545/10**18)
                if elapsed != clocks:
                    raise ValueError(f'OKI{voice+1} at update {update}: {elapsed} vs {clocks} clocks')
            last = previous[voice]
            busy = last is not None and poll[0]-last < 2*trial['lengths'][voice]
            if busy != bool(poll[1] & bit):
                raise ValueError(f'Unexpected busy bit at update {update}, voice {voice+1}')
            previous[voice] = tick
    if starts != trial.get('starts', []):
        raise ValueError(f"Unexpected OKI start offsets {starts} vs {trial.get('starts')}")
    if any(due):
        raise ValueError(f'Missing rhythm triggers {due}')
    if trial.get('cycles') and observed != dict(trial['polls']):
        raise ValueError(f"Unexpected poll clocks {observed} vs {trial['polls']}")


def verify_fm(root, kind, *options):
    nominal_differences = 0
    for trial in json.loads(subprocess.check_output(['node', scripts/f'cps1_{kind}_probe.mjs', *options])):
        early = trial['early']
        game = '1941' if early else 'sf2ce'
        marker = ('00E3', 'D01C') if early else ('00CA', 'D047')
        batch = dict(patch=trial['patch'], fmTrace=True)
        if trial.get('oki'):
            batch['lengths'] = trial.get('lengths',[18]*4)
        log = run(root, game, 0x40 if early else 1, batch)
        if '--timer-edge-lfo' in options:
            check_timer_edge_lfo(log, trial)
        if '--edge-lfo' in options:
            nominal_differences += check_edge_lfo(log, trial)
        if 'rhythm' in trial:
            check_rhythm_lfo(log, trial)
        if 'boundaryAttack' in trial:
            check_repeat_lfo(log, trial)
        pulse_times, timer_times = [], []
        actual, update, reg = [], -1, None
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _, sec, frac, pc, op, port, value = line.split()
            if op != 'W':
                continue
            if (pc, port) == marker:
                update += 1
            if port == 'F000':
                reg = int(value, 16)
            if port == 'F001' and reg not in (16, 17, 18, 20):
                actual.append([update, reg, int(value, 16)])
                if reg == 1:
                    pulse_times.append(int(sec)*10**18 + int(frac))
            if port == 'F001' and reg == 20:
                timer_times.append(int(sec)*10**18 + int(frac))
            if trial.get('oki') and port == 'F002' and update >= 0:
                actual.append([update,0xf002,int(value,16)])
        # Both drivers initialize all channels. 1941 repeats the reset
        # for the populated FM tracks at END (contiguous from FM1 here).
        if actual[175][1:] != [8,7]:
            raise ValueError(f'{game}: unexpected silence boundary {actual[175]}')
        if early:
            count = 22 * trial.get('channels',8)
            if [w[1:] for w in actual[-count:]] != [w[1:] for w in actual[:count]]:
                raise ValueError(f'{game}: unexpected channel cleanup')
            # Keep the reset in the comparison with dispatchTick.
        actual = actual[176:]
        expected = trial['expected']
        if actual != expected:
            i = next((i for i, pair in enumerate(zip(actual, expected)) if pair[0] != pair[1]),
                     min(len(actual), len(expected)))
            raise ValueError(f'{game} write {i}: {actual[i:i+3]} vs {expected[i:i+3]}')
        detail = (f"{sum(r == 1 and v == 2 for _, r, v in actual)} LFO resets" if kind == 'lfo'
                  else 'PAN before ' + ('NOTE' if trial['delayed'] else 'INSTR'))
        if 'competing' in trial:
            detail += f", {trial['mode']} with " + ('FM2 and FM3' if trial['competing'] else 'FM2')
        if 'reset' in trial:
            detail = f"{trial['mode']} REST {trial['delay']} reset={trial['reset']}"
            if trial['reset']:
                times = [round((t-pulse_times[0])*3579545/10**18) for t in pulse_times]
                wanted = [t for start,width in zip(trial['offsets'],trial['widths']) for t in (start,start+width)]
                if times != wanted:
                    raise ValueError(f"SF2CE FM {trial['writers']} reset clocks {times} vs {wanted}")
                for begin,end in zip(pulse_times[::2],pulse_times[1::2]):
                    services = sum(begin < t < end for t in timer_times)
                    if round((end-begin)*3579545/10**18) != 144 + 570*services:
                        raise ValueError('Unexpected timer service within reset pulse')
                if 'busyMask' in trial:
                    detail += f", busy mask {trial['busyMask']:#x}"
                detail += f", FM {trial['writers']}, OKI {trial['oki']}, reset clocks {times}"
        print(game, len(actual), 'matched writes,', detail, flush=True)
    if '--edge-lfo' in options:
        print(f'Nominal seek disagreed on {nominal_differences} voice decisions')


def fade_matrix425(root, lfo=False):
    args = ['node', scripts/'cps1_fade_probe.mjs', '--matrix']
    if lfo:
        args.append('--lfo')
    trials = json.loads(subprocess.check_output(args))
    for trial in trials:
        command = trial['command']
        events = [(43, 37, 0), (45, 38, 0), (55, command, 255)]
        log = run(root, 'sf2ce', 1, dict(patch=trial['patch'], fade425=events,
                                         lengths=[18]*4 + [2048, 2048]))
        update, reg, accepted = -1, None, None
        music, effects = [], []
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _, _, _, pc, op, port, value = line.split()
            val = int(value, 16)
            if (pc, op, port) == ('00CA', 'W', 'D047'):
                update += 1
            if (op, port, val) == ('R', 'F00A', 255):
                accepted = update
            if op != 'W':
                continue
            if port == 'F000':
                reg = val
            if accepted is None or update > 103:
                continue
            if port == 'F001' and reg not in (16, 17, 18, 20):
                music.append([update, reg, val])
            if port == 'F002':
                if val == 0x28:  # Music stop excluding effect voices 2 and 4.
                    music.append([update, 0xf002, val])
                else:
                    effects.append([update, val])
        if accepted != 24 or update < 104:
            raise ValueError(f'Unexpected fade window {accepted} to {update}')
        for label, actual, expected in [('music', music, trial['expected']),
                                        ('effects', effects, trial['effects'])]:
            if actual != expected:
                i = next((i for i, pair in enumerate(zip(actual, expected)) if pair[0] != pair[1]),
                         min(len(actual), len(expected)))
                raise ValueError(f'{command:X} {label} {i}: {actual[i:i+3]} vs {expected[i:i+3]}')
        print(f'{command:X}: {len(music)} music writes, {len(effects)} effect writes matched')


def fade_changes425(root):
    data=json.loads(subprocess.check_output(['node',scripts/'cps1_fade_probe.mjs','--changes']))
    patch=data['patch']
    # Loop an effect on voice 2, while music uses voice 1.
    patch.update({0x228a:0x81,0x228b:5,0x228c:34,0x228d:3})
    for trial in data['changes']:
        a,b,v=trial['first'],trial['second'],trial['speed']
        name=f'{a:X} to {b:X}/{v}'
        events=[(45,37,0),(55,a,255),(75,255,0),(trial['frame'],b,v)]
        log=run(root,'sf2ce',1,dict(patch=patch,fade425=events,lengths=[18]*4+[2048]))
        update,reg=-1,None
        ram,initial,levels,effects={},[],[],[]
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _,_,_,pc,op,port,value=line.split()
            if op!='W':
                continue
            val=int(value,16)
            if (pc,port)==('00CA','D047'):
                update+=1
            if port=='F000':
                reg=val
            if not 25<=update<=305:
                continue
            if port in ('D038','D03C','D03D','D03E','D03F'):
                ram.setdefault(update,{})[port]=val
            if port=='F001' and reg not in (16,17,18,20):
                # Drop the scheduled FM1 gate release before latch acceptance.
                if update==25 and (reg!=8 or initial or val):
                    initial.append([update,reg,val])
                elif reg==96:
                    levels.append([update,reg,val])
            if port=='F002':
                if val in (0x85,0x22):
                    effects.append((update,val))
                elif update==25:
                    initial.append([update,0xf002,val])
                else:
                    levels.append([update,0xf002,val])
        snapshot=dict.fromkeys(('D038','D03C','D03D','D03E','D03F'),0)
        states=[]
        for u in range(25,306):
            snapshot.update(ram.get(u,{}))
            states.append([int(bool(snapshot['D038'])),snapshot['D03C']+256*snapshot['D03D'],
                           snapshot['D03E'],snapshot['D03F']])
        if update<305 or effects!=[(u,x) for u in range(49,306,34) for x in (133,34,133,34)]:
            raise ValueError(f'{name} effect restarts {effects[:8]} ({len(effects)})')
        for key,actual in [('snapshots',states),('initial',initial),('levels',levels)]:
            expected=trial[key]
            if key=='levels':
                actual.sort(key=lambda x:(x[0],x[1]))
                expected.sort(key=lambda x:(x[0],x[1]))
            if actual!=expected:
                i=next((i for i,(x,y) in enumerate(zip(actual,expected)) if x!=y),min(len(actual),len(expected)))
                raise ValueError(f'{name} {key} {i}: {actual[i:i+3]} vs {expected[i:i+3]}')
        print(name,len(states),'states',len(initial),'initial writes',len(levels),'music writes',len(effects),'effect writes',flush=True)


def fade425(root):
    cases = json.loads(subprocess.check_output(['node', scripts / 'cps1_fade_probe.mjs']))
    for trial in cases['cases']:
        command, speed = trial['command'],trial['speed']
        log = run(root,'sf2ce',1,dict(patch=cases['patch'],fade425=[(55,command,speed)],lengths=[18]))
        update, reg = -1,None
        ram,actual,expected = {},[],[]
        for line in log.splitlines():
            if not line.startswith('CPS1BUS '):
                continue
            _,_,_,pc,op,port,value = line.split()
            if op != 'W':
                continue
            v = int(value,16)
            if (pc,port)==('00CA','D047'):
                update += 1
            if port=='F000':
                reg=v
            if 25 <= update <= 305:
                if port in ('D038','D03C','D03D','D03E','D03F'):
                    ram.setdefault(update,{})[port]=v
                if port=='F002' or (port=='F001' and reg==96):
                    actual.append((update,port,v))
        snapshot=dict.fromkeys(('D038','D03C','D03D','D03E','D03F'),0)
        if update<305:
            raise ValueError(f'Short fade capture: {update}')
        for n,state in enumerate(trial['states']):
            u=25+n
            snapshot.update(ram.get(u,{}))
            observed=dict(active=bool(snapshot['D038']),phase=snapshot['D03C']+256*snapshot['D03D'],
                          fm=snapshot['D03E'],oki=snapshot['D03F'])
            if observed!=state:
                raise ValueError(f'{command:X}/{speed} update {u}: {observed} vs {state}')
            if not n and command==0xf8 and speed:
                expected.extend([(u,'F001',127),(u,'F001',94),(u,'F002',120)])
            if u%3==0:
                pair=[(u,'F002',129),(u,'F002',16+state['oki'])] if state['oki']<=8 else []
                expected.extend(pair+[(u,'F001',min(127,6+state['fm']))]+pair)
        if actual!=expected:
            i=next((i for i,(a,b) in enumerate(zip(actual,expected)) if a!=b),min(len(actual),len(expected)))
            raise ValueError(f'{command:X}/{speed} write {i}: {actual[i:i+4]} vs {expected[i:i+4]}')
        print(f'SF2CE {command:X}/{speed}: {len(trial["states"])} snapshots and {len(actual)} writes matched',flush=True)


def dispatch425(root):
    # Check both vector ranges without executing any out-of-table opcodes.
    for slot,base in [(0,0xd1b),(8,0xf5b)]:
        patch = dict.fromkeys(range(0x23b6,0x23cf),0)
        patch[0x23b7+2*slot] = 0x23
        patch[0x23b8+2*slot] = 0xd0
        patch.update({0x2226:128,0x2227:1,0x2228:0,0x2229:0})
        for enabled in (False,True):
            data = [5,1,0,8,1,0,0,26,64,32]
            for group in range(32):
                if enabled:
                    for operand in range(group*8,group*8+8):
                        data.extend([25,operand])
                data.extend([7,6 if slot else 96,45])
            data.append(23)
            patch.update({0x23d0+i:v for i,v in enumerate(data)})
            log = run(root,'sf2ce',1,dict(patch=patch,dispatch425=True,lengths=[18]))
            entries,values,commands,reads = [],[],[],[]
            for line in log.splitlines():
                if line.startswith('ENTRY '):
                    entries.append(int(line.split()[1],16)-base)
                elif line.startswith('BIAS '):
                    values.append(int(line.split()[1]))
                elif line.startswith('FETCH 0579 ') and int(line.split()[2],16) >= 0x23d0:
                    reads.append(int(line.split()[2],16))
                elif line.startswith('CPS1BUS ') and ' W F002 ' in line:
                    commands.append(line.split()[-1])
            expected = [0,1,54]*2 + [52,53] + [50,51]*(256 if enabled else 0)
            if entries != expected or reads != [0x23d0] + list(range(0x23d0,0x23d0+len(data))):
                raise ValueError(f'Vectors {entries[:12]} ({len(entries)}), reads {reads[:10]} ({len(reads)})')
            if values != (list(range(256)) if enabled and not slot else []):
                raise ValueError('Unexpected SF2CE FM bias stores')
            if not enabled:
                control = commands
            elif commands != control or (slot and commands.count('81') < 32):
                raise ValueError(f'Unexpected OKI commands {commands[:10]} ({len(commands)} vs {len(control)})')
        print('SF2CE', 'OKI1' if slot else 'FM1', len(reads), 'fetches,',len(values),'bias stores,',len(commands),'OKI writes')


def dispatch200(root):
    # One controlled track. Inspect $00's actual entry to locate the end
    # of the vector table, without jumping through an out-of-table vector.
    for slot in (0, 8):
        baseline = None
        for with19 in (False, True):
            patch = dict.fromkeys(range(0x1f16,0x1f2f), 0)
            patch[0x1f17+2*slot] = 0x1f
            patch[0x1f18+2*slot] = 0x30
            data = [5,1,0,8,1,0,0,32]
            for group in range(32):
                if with19:
                    for operand in range(group*8, group*8+8):
                        data.extend([0x19,operand])
                data.extend([7, 6 if slot else 96, 45])
            data.extend([32,23])
            patch.update({0x1f30+i:v for i,v in enumerate(data)})
            log = run(root,'1941',0x40,dict(patch=patch,dispatch200=True))
            update = -1
            writes, reads, entries = [], [], []
            register = None
            timers = 0
            for line in log.splitlines():
                if line.startswith('ENTRY '):
                    entries.append(line.split()[1])
                if line.startswith('FETCH '):
                    _,pc,addr,ix,*_ = line.split()
                    if pc=='0B36' and int(ix,16)==0xd280+slot*32:
                        reads.append(int(addr,16))
                if not line.startswith('CPS1BUS '):
                    continue
                _,_,_,pc,access,port,value = line.split()
                if (pc,access,port)==('00E3','W','D01C'):
                    update += 1
                if access != 'W':
                    continue
                if port == 'F000':
                    register = int(value,16)
                if 0 <= update <= 101 and port in ('F001','F002'):
                    if port == 'F001' and register in (16,17,18,20):
                        timers += 1
                    else:
                        writes.append((update,register if port=='F001' else port,value))
            if reads != list(range(0x1f30,0x1f30+len(data))):
                raise ValueError(f'Unexpected score fetches: {reads[:12]} ({len(reads)})')
            expected = ['0891','0892','08C5'] * 2 + ['08C3','08C4','0B1B'] * (256 if with19 else 0)
            if entries != expected:
                raise ValueError(f'Unexpected handler entries: {entries[:6]} ({len(entries)})')
            if not with19:
                baseline = writes
                initial_timers = timers
            elif writes != baseline or not writes:
                i = next((i for i,pair in enumerate(zip(writes,baseline)) if pair[0]!=pair[1]),min(len(writes),len(baseline)))
                raise ValueError(f'Changed chip writes on slot {slot}: {i} {writes[i:i+5]} vs {baseline[i:i+5]}')
            else:
                print('1941', 'OKI1' if slot else 'FM1', len(reads), 'fetches,', len(writes), 'non-timer writes matched, timer writes', initial_timers, timers)


def volume_sweep(root, mode):
    batches = json.loads(subprocess.check_output(['node', scripts / 'cps1_oki_volume_probe.mjs', mode]))
    for batch in batches:
        game, command = ('1941', 0x40) if batch['early'] else ('sf2ce', 1)
        writes, _ = run(root, game, command, batch)
        actual = [[u, byte] for u, _, byte, _, _ in writes]
        expected = batch['expected']
        if actual != expected:
            i = next((i for i, pair in enumerate(zip(actual, expected)) if pair[0] != pair[1]),
                     min(len(actual), len(expected)))
            raise ValueError(f"{batch['name']} byte {i}: {actual[i:i+5]} vs {expected[i:i+5]}")
        print(batch['name'], len(actual), 'OKI bytes matched', flush=True)


def bank_reads(log, game):
    """Pair each window read with its preceding program bank selection."""
    select, fetch = ('0B32', '0B36') if game == '1941' else ('0578', '0579')
    bank = None
    reads = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, _, _, pc, op, port, value = line.split()
        if (op, port) == ('W', 'F004'):
            bank = int(value, 16) if pc == select else None
        if pc == fetch and op == 'R' and 0x8000 <= int(port, 16) < 0xc000:
            if bank not in (0, 1):
                raise ValueError('Missing bank selection before score read')
            reads.append((bank, int(port, 16), int(value, 16)))
            bank = None
    return reads


def break_snapshots(log, game, slot, end):
    # Snapshot flags before each note and END. Capture the first wait store
    # before the interrupt routine starts decrementing it.
    flags = (0xd383 if slot else 0xd283) if game == '1941' else (0xd482 if slot else 0xd302)
    fetch = '0B36' if game == '1941' else '0579'
    state, wait, octave = None, 0, None
    snapshots = []
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, _, _, pc, op, port, value = line.split()
        addr, byte = int(port, 16), int(value, 16)
        if op == 'R' and pc == fetch and end-2 <= addr <= end:
            snapshots.append([state, wait, octave])
            wait = None
        if op == 'W':
            if addr == flags:
                state = byte
            if addr == flags+1 and wait is None:
                wait = byte
            if addr == flags+4 and not slot:
                octave = byte
    return snapshots


def verify_bank_branches(root, counters=False, flags=False):
    js = """import {branchCases,predict} from './cps1_bank_probe.mjs';
    const cases=[];
    for(const version of ['2.00','4.25'])for(const slot of [0,8])
        for(const t of branchCases())cases.push({...t,version,slot,expected:predict(t,version,slot)});
    console.log(JSON.stringify(cases));"""
    if counters:
        js = "import {loopTrials} from './cps1_bank_probe.mjs'; console.log(JSON.stringify(loopTrials()))"
    if flags:
        js = "import {breakTrials} from './cps1_bank_probe.mjs'; console.log(JSON.stringify(breakTrials()))"
    cases = json.loads(subprocess.check_output(['node','--input-type=module','-e',js], cwd=scripts))
    for trial in cases:
        slot, entry = trial['slot'], trial['entry']
        game, command, header = ('1941',64,0x1f16) if trial['version']=='2.00' else ('sf2ce',1,0x23b6)
        patch = dict.fromkeys(range(header, header+25), 0)
        patch[header+1+slot*2] = entry >> 8
        patch[header+2+slot*2] = entry & 255
        patch.update({int(addr)+0x8000:value for addr,value in trial['patch'].items()})
        log = run(root, game, command, dict(patch=patch, bankProbe=True, okiControls=True, benchSeconds=2))
        actual = bank_reads(log, game)
        expected = [tuple(row) for row in trial['expected']]
        label = f"{game} slot {slot} {trial['name']} {entry:04X}"
        if actual != expected:
            raise ValueError(f'{label}: {actual[:15]} vs {expected[:15]}')
        if flags:
            snapshots = break_snapshots(log, game, slot, actual[-1][1])
            if snapshots != trial['snapshots']:
                raise ValueError(f"{label}: {snapshots} vs {trial['snapshots']}")
            print(label, len(actual), 'reads and', len(snapshots), 'snapshots matched', flush=True)
        elif counters:
            base = (0xd299 if not slot else 0xd399) if game == '1941' else (0xd31c if not slot else 0xd48c)
            writes = []
            started = False
            for line in log.splitlines():
                if not line.startswith('CPS1BUS '):
                    continue
                _, _, _, pc, op, port, value = line.split()
                address = int(port, 16)
                if op == 'R' and pc == ('0B36' if game == '1941' else '0579'):
                    if address == entry:
                        started = True
                    if address == actual[-1][1]:
                        break
                if started and op == 'W' and base <= address < base+4:
                    writes.append([address-base, int(value, 16)])
            if not writes or writes != trial['writes']:
                raise ValueError(f'''{label}: {writes[:16]} vs {trial['writes'][:16]}''')
            print(label, len(actual), 'reads and', len(writes), 'writes matched', flush=True)
        else:
            print(label, len(actual), 'branch reads matched', flush=True)


def verify_banks(root):
    for game, command, header in [('1941', 64, 0x1f16), ('sf2ce', 1, 0x23b6)]:
        log = run(root, game, command, dict(patch={}, bankProbe=True, okiControls=True))
        selections = [line.split()[-1] for line in log.splitlines()
                      if line.startswith('CPS1BUS ') and ' W F004 ' in line]
        window = [line for line in log.splitlines() if line.startswith('CPS1BUS ')
                  and line.split()[4] == 'R' and 0x8000 <= int(line.split()[5], 16) < 0xc000]
        if window or selections != ['00'] * (280 if game == '1941' else 277):
            raise ValueError(f'{game} unexpected original bank activity')
        print(game, len(selections), 'original song bank selects, no window reads', flush=True)
        for slot in (0, 8):
            for start in (0xbffc, 0xbffd, 0xbffe, 0xbfff, 0xc010):
                patch = dict.fromkeys(range(header, header+25), 0)
                patch[header+1+slot*2] = start >> 8
                patch[header+2+slot*2] = start & 255
                # Both possible continuations use only original commands.
                for offset in (0, 16):
                    for i, byte in enumerate([32, 32, 32, 23]):
                        patch[0x10000+offset+i] = byte
                for i, byte in enumerate([5, 1, 0, 32, 23]):
                    patch[start+0x8000+i] = byte
                log = run(root, game, command, dict(patch=patch, bankProbe=True, okiControls=True, benchSeconds=2))
                actual = bank_reads(log, game)
                expected = []
                addr = start
                for _ in range(8):
                    bank, window = int(addr >= 0xc000), addr & 0xbfff
                    byte = patch[0x10000+bank*0x4000+(window & 0x3fff)]
                    expected.append((bank, window, byte))
                    if byte == 23:
                        break
                    addr = (window if game == '1941' else addr)+1
                if game == 'sf2ce':
                    expected.insert(0, expected[0])
                if actual != expected:
                    raise ValueError(f'{game} slot {slot} {start:X}: {actual[:8]} vs {expected}')
                print(game, slot, hex(start), len(actual), 'banked reads matched', flush=True)


def check_fade_boundary(log, cmd, speed):
    # Cost to the first V1 ownership read, including scans without a restart.
    phase = 0xb000 if cmd == 0xf8 else 1
    steps = (0xffff-phase)//speed+1
    count = 0
    origin = active = None
    cleared = False
    following = False
    for line in log.splitlines():
        if not line.startswith('CPS1BUS '):
            continue
        _, sec, frac, pc, op, port, data = line.split()
        time = int(sec)*10**18+int(frac)
        if (pc, op, port) == ('05D9', 'R', 'F002'):
            origin, active = time, None
        if (op, port) == ('R', 'D038'):
            active = data == 'FF'
        if (pc, op, port, data) == ('00E2', 'W', 'D038', '00'):
            if cleared or not active or count+1 != steps:
                raise ValueError('Unexpected fade carry')
            cleared = True
        if (pc, op, port) != ('0CDA', 'R', 'D440') or active is None:
            continue
        if active:
            count += 1
        elif cleared:
            following = True
        expected = 648 + (160 + (cmd == 0xf9) + 22*(count == steps) if active else 0)
        clocks = ((time-origin)*3579545+5*10**17)//10**18
        if clocks != expected:
            raise ValueError(f'Fade update {count}: {clocks} vs {expected}')
    if not following or count != steps:
        raise ValueError('Incomplete fade boundary')
    return count


def verify_fade_boundary(root):
    for mode, cmd, batch in loop_fade_cases425():
        if mode != 'solo' or not cmd:
            continue
        for speed in (128, 255):
            batch.update(fade425=[(55, cmd, speed)], benchSeconds=10, boundaryProbe=True)
            log = run(root, 'sf2ce', 37, batch)
            print(hex(cmd), speed, check_fade_boundary(log, cmd, speed), 'updates matched', flush=True)


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[2] in ('--bank-branches', '--loop-counters', '--break-flags'):
        verify_bank_branches(Path(sys.argv[1]).resolve(), sys.argv[2] == '--loop-counters', sys.argv[2] == '--break-flags')
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--banks', '--fade-boundary425'):
        action = verify_banks if sys.argv[2] == '--banks' else verify_fade_boundary
        action(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-fm-load200':
        verify_fm_load200(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-concurrent200':
        verify_concurrent200(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--oki-retry425','--oki-skip425','--oki-active425','--oki-mixed425','--oki-phase425','--oki-holdout425','--oki-steady425','--oki-alternate425','--oki-tempo425','--oki-change425','--oki-gate425','--oki-duration425','--oki-table425','--oki-table-edge425','--oki-rhythm425','--oki-poly425','--oki-poly-busy425','--oki-poly-effect425','--oki-poly-resume425','--oki-poly-replace425'):
        verify_retry425(Path(sys.argv[1]).resolve(),sys.argv[2].replace('--oki-','--'))
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-burst-lengths':
        for size in range(61,68):
            print('Effect bytes',size,flush=True)
            verify_group_overrun(Path(sys.argv[1]).resolve(),burst=True,mixed=True,effect_bytes=size)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-mixed-burst':
        verify_group_overrun(Path(sys.argv[1]).resolve(),burst=True,mixed=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-effect-burst':
        verify_group_overrun(Path(sys.argv[1]).resolve(),burst=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-before-read':
        verify_group_overrun(Path(sys.argv[1]).resolve(),before_read=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-joint-effects':
        verify_group_overrun(Path(sys.argv[1]).resolve(),replace=True,joint=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-inherited-attack':
        for replace in (False,True):
            verify_group_overrun(Path(sys.argv[1]).resolve(),8,replace)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-replace-recovery':
        for phase in (1,2,3):
            verify_group_overrun(Path(sys.argv[1]).resolve(),phase,True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-replace-overrun':
        verify_group_overrun(Path(sys.argv[1]).resolve(),replace=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-alternating-staggered425':
        alternating_offset_sweep(Path(sys.argv[1]).resolve(),staggered=True)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-alternating-offset425':
        alternating_offset_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-alternating-independent425':
        alternating_independent_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-alternating-sparse425':
        alternating_sparse_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-alternating-load425':
        alternating_load_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2] in ('--oki-alternating425','--oki-alternating-edge425'):
        alternating_sweep(Path(sys.argv[1]).resolve(),sys.argv[2]=='--oki-alternating-edge425')
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-stop-late-carry':
        for phase in (2,3):
            verify_group_overrun(Path(sys.argv[1]).resolve(),phase)
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2] in ('--oki-stop-group-overrun','--oki-stop-carry'):
        verify_group_overrun(Path(sys.argv[1]).resolve(),int(sys.argv[2]=='--oki-stop-carry'))
        sys.exit(0)
    if len(sys.argv)==3 and sys.argv[2]=='--oki-stop-overrun':
        verify_overrun_stop(Path(sys.argv[1]).resolve())
        sys.exit(0)
    loop_modes={'--oki-loop-work425':'--loop-work',
                '--oki-loop-mixed-work425':'--loop-mixed-work',
                '--oki-loop-changing-gates425':'--loop-changing-gates',
                '--oki-loop-gate-work425':'--loop-gate-work',
                '--oki-loop-independent-work425':'--loop-independent-work',
                '--oki-loop-sparse-work425':'--loop-sparse-work',
                '--oki-loop-light-work425':'--loop-light-work',
                '--oki-loop-song-work425':'--loop-song-work',
                '--oki-loop-shift-work425':'--loop-shift-work',
                '--oki-loop-sustained-work425':'--loop-sustained-work',
                '--oki-loop-load-work425':'--loop-load-work',
                '--oki-loop-rhythm-work425':'--loop-rhythm-work'}
    if len(sys.argv) == 3 and sys.argv[2] in loop_modes:
        verify_loop_work425(Path(sys.argv[1]).resolve(),loop_modes[sys.argv[2]])
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-loop-fade425':
        verify_loop_fade425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-loop-phase425':
        verify_loop_phase425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-joint425':
        verify_joint425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-loop425':
        verify_loop425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-loop200':
        verify_loop200(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-effects200':
        verify_effects200(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--oki-track-end','--oki-loop-end','--oki-multi-end','--oki-interrupt-end','--oki-stop-pending','--oki-stop-boundary','--oki-stop-retry','--oki-stop-load','--oki-stop-joint','--oki-stop-mixed','--oki-stop-complete','--oki-stop-latch'):
        verify_oki_track_end(Path(sys.argv[1]).resolve(), sys.argv[2])
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-ties':
        verify_oki_ties(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-controls':
        verify_oki_controls(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--timer-frames':
        verify_timer_frames(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--pan':
        verify_fm(Path(sys.argv[1]).resolve(), 'pan')
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--tie-lfo','--phase-lfo','--multi-lfo','--oki-lfo','--restart-lfo','--edge-lfo','--repeat-lfo','--stop-lfo','--mask-lfo','--rhythm-lfo','--cycles-lfo','--loads-lfo','--tempo-lfo','--tempo-loads-lfo','--fraction-lfo','--writer-lfo','--handoff-lfo','--mixed-tempo-lfo','--fm-writer-lfo','--fm-pair-lfo','--fm-group-lfo','--mixed-group-lfo','--timer-edge-lfo','--redirect-lfo','--long-redirect-lfo','--rate-redirect-lfo','--fractional-redirect-lfo','--slide-lfo'):
        verify_fm(Path(sys.argv[1]).resolve(), 'lfo', sys.argv[2])
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--lfo':
        verify_fm(Path(sys.argv[1]).resolve(), 'lfo')
        fade_matrix425(Path(sys.argv[1]).resolve(), lfo=True)
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--fade-matrix425':
        fade_matrix425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--fade-changes425':
        fade_changes425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--fade425':
        fade425(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--dispatch200':
        dispatch200(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--oki-volume', '--oki-volume200'):
        volume_sweep(Path(sys.argv[1]).resolve(), sys.argv[2])
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-end':
        end_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-multi':
        song_sweep(Path(sys.argv[1]).resolve(),multi_cases,check_multi)
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-song':
        song_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-extended':
        extended_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] == '--oki-priority':
        priority_sweep(Path(sys.argv[1]).resolve())
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--pitch','--pitch-range','--pitch-levels','--tie-levels','--glide-tempo','--glide-floor','--tie-glide','--retarget-glide','--retarget-intervals','--fractional-glide','--break-keys','--gates','--initial-gates','--tempo','--loop-tempo','--loop-end','--tempo-conflicts','--bus','--oki-busy','--oki-stop','--oki-effects'):
        script = 'cps1_bus_probe.mjs' if sys.argv[2] in ('--bus','--oki-busy','--oki-stop','--oki-effects') else 'cps1_pitch_probe.mjs'
        batches = json.loads(subprocess.check_output(['node', scripts / script, sys.argv[2]]))
        if sys.argv[2] == '--oki-effects':
            effect_sweep(Path(sys.argv[1]).resolve(),batches)
            sys.exit(0)
        if sys.argv[2] == '--oki-stop':
            stop_sweep(Path(sys.argv[1]).resolve(),batches)
            sys.exit(0)
        if sys.argv[2] == '--oki-busy':
            busy_sweep(Path(sys.argv[1]).resolve(),batches)
            sys.exit(0)
        for batch in batches:
            early = batch['early']
            run(Path(sys.argv[1]).resolve(), '1941' if early else 'sf2ce', 0x40 if early else 1, batch)
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--levels','--levels200','--bias425','--master425','--tie425'):
        if sys.argv[2] == '--bias425':
            dispatch425(Path(sys.argv[1]).resolve())
        early = sys.argv[2] == '--levels200'
        batches = json.loads(subprocess.check_output(['node', scripts / 'cps1_level_probe.mjs', sys.argv[2]]))
        for batch in batches:
            run(Path(sys.argv[1]).resolve(), '1941' if early else 'sf2ce', 0x40 if early else 1, batch)
        sys.exit(0)
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 scripts/probe_cps1_hoot.py /path/to/roms [--pitch-range | --pitch-levels | --tie-levels | --tie-lfo | --phase-lfo | --multi-lfo | --oki-lfo | --restart-lfo | --edge-lfo | --repeat-lfo | --stop-lfo | --mask-lfo | --rhythm-lfo | --cycles-lfo | --loads-lfo | --tempo-lfo | --tempo-loads-lfo | --fraction-lfo | --writer-lfo | --handoff-lfo | --mixed-tempo-lfo | --fm-writer-lfo | --fm-pair-lfo | --fm-group-lfo | --mixed-group-lfo | --timer-edge-lfo | --timer-frames | --redirect-lfo | --long-redirect-lfo | --rate-redirect-lfo | --fractional-redirect-lfo | --slide-lfo | --glide-tempo | --glide-floor | --tie-glide | --retarget-glide | --retarget-intervals | --fractional-glide | --break-keys | --break-flags | --loop-counters | --bank-branches | --banks | --fade-boundary425 | --levels | --levels200 | --bias425 | --master425 | --tie425 | --fade425 | --fade-changes425 | --fade-matrix425 | --lfo | --pan | --pitch | --gates | --initial-gates | --tempo | --loop-tempo | --loop-end | --tempo-conflicts | --bus | --oki-busy | --oki-track-end | --oki-loop-end | --oki-multi-end | --oki-interrupt-end | --oki-stop-pending | --oki-stop-boundary | --oki-stop-retry | --oki-stop-load | --oki-stop-joint | --oki-stop-mixed | --oki-stop-complete | --oki-stop-latch | --oki-stop-overrun | --oki-stop-group-overrun | --oki-stop-carry | --oki-stop-late-carry | --oki-replace-overrun | --oki-replace-recovery | --oki-inherited-attack | --oki-joint-effects | --oki-before-read | --oki-effect-burst | --oki-mixed-burst | --oki-burst-lengths | --oki-ties | --oki-controls | --oki-volume | --oki-volume200 | --dispatch200 | --oki-stop | --oki-alternating425 | --oki-alternating-edge425 | --oki-alternating-load425 | --oki-alternating-sparse425 | --oki-alternating-independent425 | --oki-alternating-offset425 | --oki-alternating-staggered425 | --oki-fm-load200 | --oki-concurrent200 | --oki-retry425 | --oki-skip425 | --oki-active425 | --oki-mixed425 | --oki-phase425 | --oki-holdout425 | --oki-steady425 | --oki-alternate425 | --oki-tempo425 | --oki-change425 | --oki-gate425 | --oki-duration425 | --oki-table425 | --oki-table-edge425 | --oki-rhythm425 | --oki-poly425 | --oki-poly-busy425 | --oki-poly-effect425 | --oki-poly-resume425 | --oki-poly-replace425 | --oki-loop-mixed-work425 | --oki-loop-changing-gates425 | --oki-loop-gate-work425 | --oki-loop-independent-work425 | --oki-loop-sparse-work425 | --oki-loop-light-work425 | --oki-loop-song-work425 | --oki-loop-shift-work425 | --oki-loop-sustained-work425 | --oki-loop-load-work425 | --oki-loop-rhythm-work425 | --oki-loop-work425 | --oki-loop-fade425 | --oki-loop-phase425 | --oki-joint425 | --oki-loop425 | --oki-loop200 | --oki-effects200 | --oki-effects | --oki-priority | --oki-extended | --oki-song | --oki-multi | --oki-end]')
    for game, song in [('1941', 0x40), ('sf2ce', 0x01)]:
        run(Path(sys.argv[1]).resolve(), game, song)
