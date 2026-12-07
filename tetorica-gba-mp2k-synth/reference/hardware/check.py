# SPDX-License-Identifier: BSD-3-Clause
"""Check the hardware ROM's complete FIFO stimulus and all benchmark cells."""
import csv
import sys
from pathlib import Path

events = {(op, side): [] for op in "WR" for side in "AB"}
results = {}
with Path(sys.argv[1]).open() as stream:
    for row in csv.reader(stream):
        if row[0] == "result":
            index = int(row[1])
            assert index not in results
            results[index] = int(row[2])
        else:
            _, op, side, value = row
            events[op, side].append(int(value))
for side, impulse, start, period in (("A", 1024, 2048, 64), ("B", 7168, 8192, 32)):
    for op in "WR":
        data = events[op, side]
        # DMA prefetch and the timer stop can affect the final silent bytes.
        assert 16380 <= len(data) <= 16448, (op, side, len(data))
        expected = [0] * len(data)
        expected[impulse] = 64
        for i in range(start, start + 4096):
            expected[i] = 32 if (i - start) % period < period // 2 else -32
        assert data == expected, (op, side)
assert set(results) == set(range(32))
for row in range(8):
    times = [results[4*row + col] for col in range(4)]
    assert times[0] > 0 and all(a < b for a, b in zip(times, times[1:])), times
    print(("fixed", "interpolated")[row // 4], 2 << (row % 4), *times)
