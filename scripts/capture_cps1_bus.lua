-- SPDX-License-Identifier: BSD-3-Clause
-- External MAME tool for the standard CPS1 sound map, not QSound.
local machine = manager.machine
local cpu = assert(machine.devices[":audiocpu"], "Missing audiocpu")
local space = cpu.spaces["program"]
local function record(kind, address, data)
    local t = machine.time
    print(string.format("CPS1BUS %d %018d %04X %s %04X %02X",
        t.seconds, t.attoseconds, cpu.state["PC"].value, kind, address, data))
end
-- Keep both taps alive. Never return an integer from these callbacks.
cps1_bus_taps = {
    space:install_write_tap(0xf000, 0xf006, "cps1_write", function(a,d)
        if a <= 0xf002 or a == 0xf004 or a == 0xf006 then record("W",a,d) end
    end),
    space:install_read_tap(0xf000, 0xf00a, "cps1_read", function(a,d)
        if a <= 0xf002 or a == 0xf008 or a == 0xf00a then record("R",a,d) end
    end)
}
print("CPS1CAP " .. emu.app_version() .. " " .. machine.system.name)

-- Optional fixed-ROM read probes. These observe memory accesses, not decoded
-- instructions. Configure only after identifying the driver and score layout.
local function address(name)
    local raw = os.getenv(name)
    if not raw then return nil end
    assert(raw:match("^%x%x%x%x$"), name .. " must be four hex digits")
    return tonumber(raw,16)
end
local vector = address("CPS1_VECTOR")
local first, last = address("CPS1_SCORE_FIRST"), address("CPS1_SCORE_LAST")
if vector then
    assert(vector < 0x8000, "Expected fixed ROM vector")
    table.insert(cps1_bus_taps, space:install_read_tap(vector,vector,"cps1_vector",function(a,d)
        record("V",a,d)
    end))
end
if first or last then
    assert(first and last and first <= last and last < 0x8000, "Expected fixed ROM score range")
    assert(not vector or vector < first or vector > last, "Overlapping probes")
    table.insert(cps1_bus_taps, space:install_read_tap(first,last,"cps1_score",function(a,d)
        record("S",a,d)
    end))
end

-- Opt in only for a known work RAM range. Keep stack traffic out of the log.
local lo, hi = address("CPS1_RAM_FIRST"), address("CPS1_RAM_LAST")
if lo or hi then
    assert(lo and hi and lo >= 0xd000 and lo <= hi and hi <= 0xd7ff, "Expected CPS1 work RAM range")
    table.insert(cps1_bus_taps, space:install_write_tap(lo,hi,"cps1_ram",function(a,d)
        record("W",a,d)
    end))
end
