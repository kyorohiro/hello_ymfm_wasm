# SPDX-License-Identifier: BSD-3-Clause
"""ROM-free checks for the SF2CE status cache probe."""
import unittest

from probe_cps1_hoot import stop_trace, verify_stops


class StopProbeTest(unittest.TestCase):
    def test_ignore_observer_and_post_stop_reads(self):
        log = """CPS1BUS 0 1 00CA W D047 00
CPS1BUS 0 2 05D9 R F002 F3
CPS1BUS 0 3 05DD W D022 F3
CPS1BUS 0 4 00CA W D047 01
CPS1BUS 0 5 06B4 R D022 F3
CPS1BUS 0 6 06BD R F002 F2
CPS1BUS 0 7 06BD W F002 08
CPS1BUS 0 8 06C0 R F002 F0
CPS1BUS 0 9 06B4 R D022 F3"""
        self.assertEqual(stop_trace(log, {'end': 1}), [(1,2,243,5),(1,2,243,9)])
        with self.assertRaisesRegex(ValueError, 'status cache'):
            stop_trace(log.replace('W D022 F3','W D022 F1'), {'end': 1})

    def test_stop_after_natural_end(self):
        batch = {'expected': [(u,0xf002,0x81) for u in (1,1,2,2)]}
        writes, observations, decisions = [], [], []
        for update,cache in [(1,0),(2,3)]:
            at = update*10**15
            for voice in range(4):
                mask = 1 << voice
                decisions.append((update,at-100,cache,at-50))
                def command(pc,value,before,after):
                    writes.append((update,pc,value,0,at))
                    observations.append((update,pc,value,before,after,at,at+1))
                if update == 2 and voice < 2:
                    # V1 expired after the poll, V2 still busy.
                    command('06BD',8*mask,0 if voice == 0 else mask,0)
                command('06DB',129+voice,0,0)
                command('06E1',16*mask,0,mask)
                command('06F6',129+voice,mask,mask)
                command('06FB',16*mask,mask,mask)
        _,counts,_ = verify_stops(batch,writes,observations,decisions)
        self.assertEqual(counts, dict(idle=2,expired=1,busy=1))
        del observations[16], writes[16]
        with self.assertRaisesRegex(ValueError, 'Unexpected stop'):
            verify_stops(batch,writes,observations,decisions)


if __name__ == '__main__':
    unittest.main()
