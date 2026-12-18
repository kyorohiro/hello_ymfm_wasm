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
            script = probe.replace('print("SEND")', '\n'.join(edits)+'\nprint("SEND")')
        (Path(tmp) / 'probe.lua').write_text(script)
        env = {k:v for k,v in os.environ.items() if not k.startswith('CPS1_')}
        if batch and batch.get('name','').startswith('gates'):
            env.update(CPS1_VECTOR='0038', CPS1_RAM_FIRST='D000' if batch.get('tempoWrites') else 'D280', CPS1_RAM_LAST='D3FF')
        if batch and batch.get('name','').startswith('bus-'):
            env.update(CPS1_RAM_FIRST='D000', CPS1_RAM_LAST='D049')
        for song in ([command] if batch else [0, command]):
            result = subprocess.run(['mame', game, '-noreadconfig','-rompath',tmp,'-bench','4',
                                     '-autoboot_delay','0','-autoboot_script','probe.lua'],
                                    cwd=tmp, env={**env,'SDL_VIDEO_DRIVER':'dummy','SONG':str(song)},
                                    capture_output=True, text=True, timeout=45)
            if result.returncode or 'SEND\n' not in result.stdout:
                raise RuntimeError(result.stderr[-500:] + result.stdout[-300:])
            if batch:
                if batch.get('name','').startswith('bus-'):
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
    tick = [0]*8
    events = [[] for _ in tick]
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
        if 0 <= ch < 8 and pc == gate_pc and offset == (6 if early else 5):
            pending[ch] = (tick[ch]+1, value)
        if 0 <= ch < 8 and pc == wait_pc and offset == (4 if early else 3):
            tick[ch] += 1
            pending[ch] = None
            if ch == 0:
                waits.append((vectors, int(sec)*10**18 + int(frac)))
        if port == 'F000':
            register = value
        elif port == 'F001' and register == 8:
            ch = value & 7
            if pending[ch] and pending[ch][1] not in (0,255,254):
                raise ValueError('Key write at unexpected gate value')
            events[ch].append([pending[ch][0] if pending[ch] else tick[ch],value])
    if batch.get('tempoWrites'):
        expected_writes = [(update,offset,value) for update,tempo in batch['tempoWrites']
                           for offset,value in [(2,tempo & 255),(3,tempo >> 8),(0,0)]]
        if tempo_writes != expected_writes:
            raise ValueError(f'Unexpected tempo or phase writes {tempo_writes}')
    for ch, expected in enumerate(batch['expected']):
        actual = events[ch][2:-2] if early else events[ch][2:]
        if events[ch][:2] != [[0,120+ch],[0,ch]] or (early and events[ch][-2:] != [[batch['updates'],120+ch],[batch['updates'],ch]]):
            raise ValueError(f'Unexpected initialization or cleanup key writes {events[ch]} ticks {tick}')
        if actual != expected:
            raise ValueError(f'FM{ch+1} {actual} vs {expected}, ticks {tick}')
    if tick != [batch['updates']]*8 or not vectors:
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


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[2] in ('--pitch','--gates','--tempo','--tempo-conflicts','--bus'):
        script = 'cps1_bus_probe.mjs' if sys.argv[2] == '--bus' else 'cps1_pitch_probe.mjs'
        batches = json.loads(subprocess.check_output(['node', scripts / script, sys.argv[2]]))
        for batch in batches:
            early = batch['early']
            run(Path(sys.argv[1]).resolve(), '1941' if early else 'sf2ce', 0x40 if early else 1, batch)
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[2] in ('--levels','--levels200'):
        early = sys.argv[2] == '--levels200'
        batches = json.loads(subprocess.check_output(['node', scripts / 'cps1_level_probe.mjs', sys.argv[2]]))
        for batch in batches:
            run(Path(sys.argv[1]).resolve(), '1941' if early else 'sf2ce', 0x40 if early else 1, batch)
        sys.exit(0)
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 scripts/probe_cps1_hoot.py /path/to/roms [--levels | --levels200 | --pitch | --gates | --tempo | --tempo-conflicts | --bus]')
    for game, song in [('1941', 0x40), ('sf2ce', 0x01)]:
        run(Path(sys.argv[1]).resolve(), game, song)
