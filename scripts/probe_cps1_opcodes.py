# SPDX-License-Identifier: BSD-3-Clause
"""Exercise isolated control handlers in local CPS1 Z80 programs using MAME."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile

# ROM member, control dispatch entry, little-endian vector table, depth table
PROFILES = {
    'msword': ('ms_09.12b', 0xd20, 0xd24, None),
    'qtono2j': ('tn2j_09.12a', 0xa61, 0xa6e, 0xdee),
    'megaman': ('rcm_09.9', 0xa6b, 0xa78, 0xe02),
}


def harness(entry, late, cases):
    # No interrupts. Private stack and one scratch track per case.
    code = bytearray([0xf3, 0x31, 0xff, 0xd7])
    for i, (op, _) in enumerate(cases):
        ix = 0xd100 + 48*i
        operand = 0x7000 + 2*i
        def word(n):
            return [n & 255, n >> 8]
        code.extend([0xdd,0x21,*word(ix), 0x11,*word(operand), 0xed,0x53,*word(ix)])
        # Seed flag bits and enable master level handling.
        for addr, v in [(ix+32,0xc3),(0xd005,1),(0xd019,127),(0xd01b,127),(0xd030,1)]:
            code.extend([0x3e,v,0x32,*word(addr)])
        code.extend([0x3e,op,0xcd,*word(entry)])
        if late:
            # DE now follows the synthetic packed rest.
            code.extend([0xed,0x53,*word(ix)])
        code.extend([0x3a,*word(0xd031 if late else 0xd045),0x32,*word(ix+40)])
    code.extend([0x3e,0xab,0x32,0xff,0xd0,0x76])
    return code


def capture(root, game, code, payload, lua, *, fm5=None, scan5=False, tracks5=False, fade5=False, seconds=1):
    member = PROFILES[game][0]
    with zipfile.ZipFile(root/(game+'.zip')) as archive:
        data = archive.read(member)
    if game=='qtono2j' and len(data)==32768:
        data += bytes([255])*32768
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)/game
        folder.mkdir()
        xml = ET.fromstring(subprocess.check_output(['mame',game,'-listxml'],cwd=tmp))
        machine = xml.find(f"./machine[@name='{game}']")
        for rom in machine.findall('rom'):
            path = folder/rom.get('name')
            image = bytearray(int(rom.get('size')))
            if rom.get('region')=='audiocpu':
                if hashlib.sha1(data).hexdigest()!=rom.get('sha1'):
                    raise ValueError(f'{game} audio ROM SHA-1 mismatch')
                image = bytearray(data)
                if code is not None:
                    image[:3] = bytes([0xc3,0,0x50])
                    image[0x5000:0x5000+len(code)] = code
                image[0x7000:0x7000+len(payload)] = payload
                if scan5:
                    # Return immediately after the original OKI scan.
                    image[{"qtono2j":0x1b0,"megaman":0x1bd}[game]] = 0xc9
                if fade5:
                    # Isolate one host update, before the music pass.
                    image[{"qtono2j":0x1de,"megaman":0x1eb}[game]] = 0xc9
                if tracks5:
                    # Return after all four OKI track pairs have run.
                    image[{"qtono2j":0x257,"megaman":0x264}[game]] = 0xc9
                if fm5 is not None:
                    if game not in ("qtono2j","megaman") or not 0 < len(fm5) <= 8192 or len(fm5)%32:
                        raise ValueError("Expected 5.x FM records")
                    image[0x1000:0x1000+len(fm5)] = fm5
            path.write_bytes(image)
        script = Path(tmp)/'check.lua'
        script.write_text(lua)
        result = subprocess.run(['mame',game,'-noreadconfig','-rompath',tmp,
            '-bench',str(seconds),'-autoboot_delay','0','-autoboot_script',str(script)],
            cwd=tmp,text=True,capture_output=True,env=dict(os.environ, SDL_VIDEO_DRIVER="dummy"),timeout=40)
        if result.returncode:
            raise RuntimeError(result.stderr[-600:])
        output = result.stdout
    return data, output


def run(root, game):
    _, entry, table, depth = PROFILES[game]
    cases = [(op,v) for op in range(0x18,0x20 if depth else 0x1b) for v in (0,1,0x36,0xff)]
    payload = bytes(x for _,v in cases for x in (v,0x20))
    data, output = capture(root, game, harness(entry,depth,cases), payload, """
local s = manager.machine.devices[":audiocpu"].spaces["program"]
emu.register_frame_done(function()
  if s:read_u8(0xd0ff) == 0xab then
    for i=0,%d do
      local a=0xd100+48*i
      local row="CHECK"
      for _,n in ipairs({0,1,20,32,33,34,35,36,40}) do
        row=row.." "..s:read_u8(a+n)
      end
      print(row)
    end
    s:write_u8(0xd0ff,0)
  end
end)
""" % (len(cases)-1))
    rows = [list(map(int,l.split()[1:])) for l in output.splitlines() if l.startswith('CHECK ')]
    if len(rows)!=len(cases):
        raise ValueError(f'{game}: incomplete probe ({len(rows)} results)')
    master=0
    for i,((op,v),row) in enumerate(zip(cases,rows,strict=True)):
        pc=0x7000+2*i+(2 if depth else 1)
        if op==0x1a:
            master=(((2*v+1)&255)*127)>>8 if depth else (127-v)&255
        index=depth+((2*v)&255) if depth and op==0x1b else None
        flags=(0xc2|v) if op==0x1e else 0xc3
        expected=[pc&255,pc>>8,v if not depth and op==0x19 else 0,flags,
                  v if op==0x1d else 0,0,data[index+1] if index else 0,
                  data[index] if index else 0,master]
        if row!=expected:
            raise ValueError(f'{game} {op:02X} {v:02X}: {row} != {expected}')
    targets=[int.from_bytes(data[table+2*op:table+2*op+2],'little')
             for op in range(0x18,0x20 if depth else 0x1b)]
    print(game,len(rows),'checks passed, $18 onward:',*(f'{v:04X}' for v in targets))


if __name__=='__main__':
    for name in PROFILES:
        run(Path(sys.argv[1]),name)
