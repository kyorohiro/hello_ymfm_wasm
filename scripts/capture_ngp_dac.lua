-- SPDX-License-Identifier: BSD-3-Clause
-- In MAME's Lua console, at the same origin as the VGM capture:
-- dofile("scripts/capture_ngp_dac.lua")
-- Call ngp_dac_stop() to finish and open the printed CSV in SoundChip > DAC.
local machine = manager.machine
assert(machine.system.name == "ngp" or machine.system.name == "ngpc", "Select ngp or ngpc")
assert(not ngp_dac_stop, "A DAC capture is already running")
local space = machine.devices[":maincpu"].spaces["program"]
assert(space.data_width == 16 or space.data_width == 8, "Unexpected program bus width")
local path = "ngp-dac-" .. os.date("%Y%m%d-%H%M%S") .. ".csv"
local file = assert(io.open(path, "w"))
file:write("tick,side,value\n")
local origin = machine.time
local tap = space:install_write_tap(0xa2, 0xa3, "ngp-dac", function(offset, data, mask)
    local tick = (machine.time - origin):as_ticks(44100)
    for lane = 0, space.data_width // 8 - 1 do
        local addr = offset + lane
        if (mask & (0xff << (lane * 8))) ~= 0 and (addr == 0xa2 or addr == 0xa3) then
            file:write(string.format("%d,%s,%d\n", tick, addr == 0xa2 and "R" or "L", (data >> (lane * 8)) & 255))
        end
    end
end)
function ngp_dac_stop()
    tap:remove()
    file:close()
    ngp_dac_stop = nil
    print("Saved " .. path)
end
print("Capturing to " .. path)
