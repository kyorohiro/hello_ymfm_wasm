# SPDX-License-Identifier: BSD-3-Clause
"""Exercise the original CPS1 host input, ring and music loop with synthetic port data."""
import sys
from pathlib import Path
from probe_cps1_opcodes import capture

LUA = """
local cpu=manager.machine.devices[":audiocpu"]
local s=cpu.spaces["program"]
local n,k=-2,0
local head=early and 0xd011 or 0xd012
local stride=early and 1 or 2
irq=s:install_write_tap(0xd000,0xd000,"irq",function(a,d)
 if n>=0 then k=k+1 end
end)
ports=s:install_read_tap(0xf008,0xf00a,"ports",function(a,d)
 local pair=stream[k] or {255,0}
 if a==(early and 0xf008 or 0xf00a) then return pair[1] end
 if a==(early and 0xf00a or 0xf008) then return pair[2] end
end)
busy=s:install_read_tap(0xf002,0xf002,"busy",function() if n>=0 then return 15 end end)
ring=s:install_write_tap(head,head+1,"ring",function(a,d)
 if n<0 then return end
 if a==head then print("B W "..k.." "..d)
 else
  local p=(d-stride)%(64*stride)
  print("B R "..k.." "..d.." "..s:read_u8(0xd100+p).." "..s:read_u8((early and 0xd140 or 0xd101)+p))
 end
end)
music=s:install_write_tap(0xd029,0xd029,"music",function(a,d)
 if cpu.state["PC"].value~=(early and 0x1f2 or 0x1ff) then return end
 n=n+1
 if n==-1 then
  s:write_u16(0xd024,100)
  if early then s:write_u8(0xd013,255) else s:write_u16(0xd014,256) end
  s:write_u16(early and 0xd014 or 0xd016,0x7000)
  return
 end
 local row={k,256*d+s:read_u8(0xd028),s:read_u16(0xd034),s:read_u8(0xd036)}
 for i=0,3 do
  table.insert(row,s:read_u8(0xd480+80*i+37))
  table.insert(row,s:read_u8(0xd183+8*i))
 end
 print("B M "..table.concat(row," "))
end)
"""


def run(root, game, stream, effects):
    early = game == 'qtono2j'
    payload = bytearray(512)
    for i, record in enumerate(effects, 1):
        payload[2*i:2*i+2] = (0x7000+len(payload)).to_bytes(2,'big')
        payload.extend(record)
    inputs = ','.join('{%d,%d}' % pair for pair in stream)
    lua = 'local early=%s; local stream={%s}\n' % (str(early).lower(), inputs)
    _, out = capture(root, game, None, payload, lua+LUA, seconds=2)
    for line in out.splitlines():
        if line.startswith('B '):
            _,tag,*args = line.split()
            yield tag, *map(int,args)


def compare(root, game, case):
    rows = []
    cursors = {}
    stride = 1 if game == 'qtono2j' else 2
    for tag, irq, *data in run(root, game, map(tuple, case['stream']), case['effects']):
        if tag in ('W', 'R'):
            cursor = data.pop(0)
            if tag in cursors and cursor != (cursors[tag]+stride) % (64*stride):
                raise ValueError((game, tag, irq, cursor))
            cursors[tag] = cursor
        if irq <= 528:
            rows.append([tag, irq, *data])
    expected = case[game]
    if rows != expected:
        i = next((j for j, (x, y) in enumerate(zip(rows, expected)) if x != y),
                 min(len(rows), len(expected)))
        raise ValueError((game, case['name'], i, rows[i:i+2], expected[i:i+2]))
    print(game, case['name'], 'matched W/R/M', *(sum(r[0] == t for r in rows) for t in 'WRM'))


if __name__ == '__main__':
    import json
    import subprocess
    cases = json.loads(subprocess.check_output(['node','--input-type=module','-e',"""
      import {cases,predict} from './cps1_host_burst5.mjs';
      console.log(JSON.stringify(cases().map(c=>({...c,
        qtono2j:predict(true,c,528),megaman:predict(false,c,528)}))));
    """], cwd=Path(__file__).resolve().parent))
    for case in cases:
        for game in ['qtono2j', 'megaman']:
            compare(Path(sys.argv[1]), game, case)
