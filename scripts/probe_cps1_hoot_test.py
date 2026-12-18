# SPDX-License-Identifier: BSD-3-Clause
"""ROM-free checks for the SF2CE status and ownership probes."""
import unittest

from probe_cps1_hoot import stop_trace, verify_stops, verify_effect, check_priority, check_extended, extended_cases, check_song, check_multi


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


class EffectProbeTest(unittest.TestCase):
    def test_effect_steals_second_voice_until_next_note(self):
        batch = dict(effect=(1,35,1,200),
                     expected=[(u,0xf002,0x81) for u in (3,3,6,6,9,9)])
        ownership = [(4,'0375',2),(8,'0D16',0)]
        events = []
        # V2 is taken after the first note and skips the middle note.
        for update,phrases in [(3,[1,2,3,4]),(4,[0,5,0,0]),(6,[1,0,3,4]),(9,[1,2,3,4])]:
            for voice,phrase in enumerate(phrases):
                if not phrase:
                    continue
                bit = 1 << voice
                if update > 3 and (update,phrase) != (9,2):
                    events.append((update,'06BD',8*bit,bit,0,0,0))
                events.extend([(update,'06DB',128+phrase,0,0,0,0),
                               (update,'06E1',16*bit,0,bit,0,0),
                               (update,'06F6',128+phrase,bit,bit,0,0),
                               (update,'06FB',16*bit,bit,bit,0,0)])
        verify_effect(batch,events,ownership)
        with self.assertRaisesRegex(ValueError, 'effect mask'):
            verify_effect(batch,events,[(4,'0375',1),ownership[1]])
        with self.assertRaisesRegex(ValueError, 'OKI writes'):
            verify_effect(batch,[e for e in events if e[:3] != (4,'06BD',16)],ownership)
        with self.assertRaisesRegex(ValueError, 'OKI writes'):
            verify_effect(batch,[e for e in events if e[:3] != (9,'06DB',130)],ownership)


class PriorityProbeTest(unittest.TestCase):
    def test_higher_one_shot_interrupts_then_saved_effect_restarts(self):
        events,ram = [],[]
        for voice in range(4):
            bit = 1 << voice
            base = 0xd440 + 16*voice
            ram.append((base+4,3))
            for index,phrase in enumerate((5,6,5,5)):
                ram.append((base+1,5 if index==1 else 3))
                if index == 1:
                    events.append((1,'06BD',8*bit,bit,0,0,0))
                events.extend([(1,'06DB',128+phrase,0,0,0,0),
                               (1,'06E1',16*bit,0,bit,0,0),
                               (1,'06F6',128+phrase,bit,bit,0,0),
                               (1,'06FB',16*bit,bit,bit,0,0)])
        self.assertEqual(check_priority(0x81,0x80,5,events,ram),(True,5))
        with self.assertRaisesRegex(ValueError,'Unexpected restarts'):
            check_priority(0x81,0x80,3,events,ram)
        with self.assertRaisesRegex(ValueError,'saved priority'):
            check_priority(0x81,0x80,5,events,ram+[(0xd444,0)])
        with self.assertRaisesRegex(ValueError,'active effect'):
            check_priority(0x81,0x80,5,events[:4]+events[5:],ram)


class ExtendedProbeTest(unittest.TestCase):
    def test_zero_priority_does_not_loop(self):
        name,batch,expected = next(extended_cases())
        self.assertEqual(name,'zero-alone')
        events,ram = [],[]
        for voice in range(4):
            mask = 1 << voice
            base = 0xd440+voice*16
            ram.extend([(base+1,0),(base+4,0),(base+1,0)])
            events.extend([(1,'06DB',133,0,0,0,0),
                           (1,'06E1',mask*16,0,mask,0,0),
                           (1,'06F6',133,mask,mask,0,0),
                           (1,'06FB',mask*16,mask,mask,0,0)])
        check_extended(batch,expected,events,ram)
        with self.assertRaisesRegex(ValueError,'effect order'):
            check_extended(batch,expected,events+events[:4],ram)

    def test_cancel_requires_mask_and_status_transition(self):
        _,batch,expected = next(case for case in extended_cases() if case[0]=='cancel-f5-1-37')
        for value,after in [(8,14),(32,15)]:
            with self.assertRaisesRegex(ValueError,'cancellation'):
                check_extended(batch,expected,[(1,'05CC',value,15,after,0,0)],[])


class SongProbeTest(unittest.TestCase):
    def test_third_slot_retains_priority_after_song_change(self):
        params = (2,0xf5,True,1)
        sweep = list(range(8))
        ram = [('key','06A6',k) for k in sweep+[3,3]+sweep+[3]*3]
        ram.extend([(1,'0375',4),(0xd461,3),(1,'0486',0)])
        rows = []
        def stop(mask):
            rows.append((1,'05CC',mask*8,mask,0,0,0))
        def start(mask,phrase):
            rows.extend([(1,'06DB',128+phrase,0,0,0,0),
                         (1,'06E1',16*mask,0,mask,0,0),
                         (1,'06F6',128+phrase,mask,mask,0,0),
                         (1,'06FB',16*mask,mask,mask,0,0)])
        stop(15)
        for mask,phrase in zip((1,2,4,8),(1,2,3,4)):
            start(mask,phrase)
        start(4,5)
        stop(4)
        for mask,phrase in zip((1,2,4,8),(1,2,3,4)):
            start(mask,phrase)
        stop(15)
        for _ in range(3):
            for mask,phrase in zip((1,2,4,8),(2,3,4,1)):
                start(mask,phrase)
        check_song(params,rows,ram)
        with self.assertRaisesRegex(ValueError,'priority'):
            check_song(params,rows,ram+[(0xd461,0)])
        with self.assertRaisesRegex(ValueError,'FM key'):
            check_song(params,rows,ram[1:])
        start(4,6)
        with self.assertRaisesRegex(ValueError,'OKI starts'):
            check_song(params,rows,ram)


class MultiEffectTest(unittest.TestCase):
    def test_music_stop_with_all_voices_owned(self):
        params = (15,0xf7)
        sweep = list(range(8))
        ram = [('key','06A6',k) for k in sweep+[3]+sweep]
        ram.extend((1,'0375',mask) for mask in (1,3,7,15))
        rows = [(1,'05CC',120,0,0,0,0)]
        for _ in range(3):
            for mask in (1,2,4,8):
                rows.extend([(1,'06DB',133,0,0,0,0),
                             (1,'06E1',16*mask,0,mask,0,0),
                             (1,'06F6',133,mask,mask,0,0),
                             (1,'06FB',16*mask,mask,mask,0,0)])
        check_multi(params,rows,ram)
        with self.assertRaisesRegex(ValueError,'stop mask'):
            check_multi(params,rows+[(1,'05CC',120,15,0,0,0)],ram)
        with self.assertRaisesRegex(ValueError,'ownership'):
            check_multi(params,rows,ram[:-1])
        with self.assertRaisesRegex(ValueError,'OKI starts'):
            check_multi(params,rows[:-4],ram)

    def test_nonadjacent_masks_separate_music_and_effects(self):
        setup = (1,'05CC',120,0,0,0,0)
        for cmd,wrong in [(0xf2,10),(0xf7,5)]:
            with self.assertRaisesRegex(ValueError,'stop mask'):
                check_multi((5,cmd),[setup,(1,'05CC',wrong*8,15,15^wrong,0,0)],[])


if __name__ == '__main__':
    unittest.main()
