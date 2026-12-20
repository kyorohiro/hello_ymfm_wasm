# SPDX-License-Identifier: BSD-3-Clause
"""ROM-free checks for 1941 and SF2CE status and ownership probes."""
import unittest

from probe_cps1_hoot import check_overrun_stop, check_stop_load, check_retry_stop, interrupted_returns200, check_oki_track_end, check_timer_edge_lfo, bank_reads, check_fade_boundary, check_edge_lfo, check_repeat_lfo, check_rhythm_lfo
from probe_cps1_hoot import check_loop_work425, check_loop_fade425, check_loop_phase425, check_joint425, check_joint_repeats425, preview_offsets, check_retry425, check_loop425, check_concurrent200, check_loop200, stop_trace, verify_stops, verify_effect, check_priority, check_extended, extended_cases, check_song, check_multi


class EdgeLfoTest(unittest.TestCase):
    def test_oki_end_requires_fetch_busy_tail_and_natural_finish(self):
        trial = dict(early=False, voice=1, effect=False, expected=[[0,129],[0,16]],
                     endPC=[0x2400], ends=[1])
        marker = 'CPS1BUS 0 0 00CA W D047 00'
        rows = [marker, 'CPS1BUS 0 0 06DE W F002 81', 'CPS1BUS 0 0 06E1 W F002 10',
                marker, 'FETCH 0579 2400 D200 0 0']
        rows += [f'OKISTATUS {frame} {15 if frame < 67 else 0}' for frame in range(31,96)]
        log = '\n'.join(rows)
        self.assertEqual(check_oki_track_end(log,trial),2)
        for invalid in (log.replace('FETCH','SKIP'), log.replace('55 15','55 14'),
                        log.replace('80 0','80 1'),log+'\nCPS1BUS 0 0 06BD W F002 08'):
            with self.assertRaises(ValueError):
                check_oki_track_end(invalid,trial)

    def test_loop_tail_requires_ownership_until_stop(self):
        trial = dict(early=False, voice=2, effect=True, looping=True,
                     expected=[[103,16]], endPC=[0x2400], ends=[6])
        rows = []
        for update in range(104):
            rows.append('CPS1BUS 0 0 00CA W D047 00')
            if update == 4:
                rows.append('CPS1BUS 0 0 0000 W D050 02')
            if update == 6:
                rows.append('FETCH 0579 2400 D200 0 0')
        rows.extend(['CPS1BUS 0 0 0000 W D050 00','CPS1BUS 0 0 0000 W F002 10'])
        rows.extend(f'OKISTATUS {f} {15 if f < 67 else 2 if f < 131 else 0}' for f in range(31,161))
        log = '\n'.join(rows)
        self.assertEqual(check_oki_track_end(log,trial),1)
        for invalid in (log.replace('D050 02','D050 01'),log.replace('130 2','130 0'),
                        log.replace('131 0','131 2'),log.replace('F002 10','F002 78')):
            with self.assertRaises(ValueError):
                check_oki_track_end(invalid,trial)

    def test_stop_load_checks_relative_delays(self):
        def event(clk, text):
            return f'CPS1BUS 0 {clk*10**18//3579545} {text}'
        trial = dict(timing=dict(pollToRetry=1653, pollToStop=16192))
        rows = [event(10,'05D9 R F002 FE'),event(1305,'0179 SEND 800180 F2'),
                event(1663,'06FB W F002 10'),event(16217,'05CC W F002 08')]
        self.assertEqual(check_stop_load('\n'.join(rows),trial),(14554,15))
        for bad in [rows[1:],rows[:-1],rows[:2]+[event(1664,'06FB W F002 10'),rows[-1]],
                    rows[:-1]+[event(16245,'05CC W F002 08')]]:
            with self.assertRaises(ValueError):
                check_stop_load('\n'.join(bad),trial)

    def test_overrun_keeps_busy_companions_and_finishes_later_pairs(self):
        trial = dict(pairs=[[1,1092,9046],[4,51127,59651]],index=0,stop=69447)
        rows = [(0,'05D9 R F002 F6'),(1062,'06DB W F002 85'),(1092,'06E1 W F002 10'),
                (9020,'06F6 SEND 800180 F2'),(9020,'06F6 W F002 85'),(9046,'06FB W F002 10'),
                (13890,'0044 R F008 F2'),(28218,'0044 R F008 F2'),
                (51097,'06DB W F002 88'),(51127,'06E1 W F002 80'),
                (59625,'06F6 W F002 88'),(59651,'06FB W F002 80'),(69448,'05CC W F002 78')]
        log = '\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in rows)
        self.assertEqual(check_overrun_stop(log,trial,1),1)
        for bad in (log.replace('F002 F6','F002 F0'),log.replace('F002 78','F002 48'),
                    log.replace('F002 88','F002 86')):
            with self.assertRaises(ValueError):
                check_overrun_stop(bad,trial,1)

    def test_overwritten_effect_requires_no_intervening_read(self):
        trial=dict(pairs=[[1,1092,9046]],index=0,secondIndex=0,beforeRead=True,
                   shared=True,writes=[])
        rows=[(0,'05D9 R F002 FE'),(1062,'06DB W F002 85'),(1092,'06E1 SEND 800180 29'),
              (1092,'06E1 W F002 10'),(9020,'06F6 SEND 800180 2A'),(9020,'06F6 W F002 85'),
              (9046,'06FB W F002 10'),(13862,'0044 R F008 2A')]
        rows.extend((t,'05D9 R F002 FF') for t in (20000,30000,40000,50000))
        def log(events):
            return '\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in sorted(events))
        self.assertEqual(check_overrun_stop(log(rows),trial,1),4)
        for extra in [(5000,'0044 R F008 29'),(5000,'0044 R F008 00'),(21000,'06BD W F002 40')]:
            with self.assertRaises(ValueError):
                check_overrun_stop(log(rows+[extra]),trial,1)

    def test_replacement_returns_on_first_idle_poll(self):
        trial = dict(pairs=[[1,1092,9046]],index=0,voice=1,resume=True,
                     commands=[8,137,16,137,16],times=[33018,33178,33935])
        rows = [(0,'05D9 R F002 FE'),(1062,'06DB W F002 85'),(1092,'06E1 W F002 10'),
                (9020,'06F6 SEND 800180 29'),(9020,'06F6 W F002 85'),(9046,'06FB W F002 10'),
                (13862,'0044 R F008 29'),(33018,'06BD W F002 08'),
                (33148,'06DB W F002 89'),(33178,'06E1 W F002 10'),
                (33909,'06F6 W F002 89'),(33935,'06FB W F002 10'),
                (86032,'05D9 R F002 FF'),(100349,'05D9 R F002 F0')]
        for i in range(4):
            for j,(pc,byte) in enumerate(zip(['06DB','06E1','06F6','06FB'],[133+i,16<<i]*2)):
                rows.append((101000+2000*i+100*j,f'{pc} W F002 {byte:02X}'))
        rows.append((114700,'05D9 R F002 FF'))
        log='\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in rows)
        self.assertEqual(check_overrun_stop(log,trial,1),9)
        shifted = dict(trial,recovered=True,times=[t-17 for t in trial['times']])
        self.assertEqual(check_overrun_stop(log,shifted,1),9)
        for bad in (dict(shifted,recovered=False),dict(shifted,times=[33001,33161,33919]),
                    dict(shifted,times=[t-43 for t in trial['times']])):
            with self.assertRaises(ValueError):
                check_overrun_stop(log,bad,1)
        for bad in (log.replace('F002 FF','F002 FE',1),log.replace('06BD W F002 08','06BD W F002 78'),
                    log.replace('F008 29','F008 28')):
            with self.assertRaises(ValueError):
                check_overrun_stop(bad,trial,1)

    def test_recovery_requires_busy_attack_and_measured_interval(self):
        trial = dict(pairs=[[1,934,1691],[3,4442,5769]],index=1,stop=23627,intervals=[51615])
        rows = [(-51615,'05D9 R F002 FF'),(0,'05D9 R F002 FA'),
                (904,'06DB W F002 85'),(934,'06E1 W F002 10'),
                (1665,'06F6 W F002 85'),(1691,'06FB W F002 10'),
                (4412,'06DB W F002 87'),(4442,'06E1 W F002 40'),
                (5743,'06F6 SEND 800180 F2'),(5743,'06F6 W F002 87'),
                (5769,'06FB W F002 40'),(19610,'0044 R F008 F2'),(23628,'05CC W F002 78')]
        log = '\n'.join(f'CPS1BUS 0 {(t+51615)*10**18//3579545} {event}' for t,event in rows)
        self.assertEqual(check_overrun_stop(log,trial,2),1)
        with self.assertRaisesRegex(ValueError,'before recovery'):
            check_overrun_stop(log.replace('F002 FF','F002 FE'),trial,2)
        with self.assertRaisesRegex(ValueError,'scan duration'):
            check_overrun_stop(log,dict(trial,intervals=[51614]),2)

    def test_recovery_checks_all_prior_intervals_and_busy_bits(self):
        trial = dict(pairs=[[1,934,1691],[3,4442,5199]],index=1,stop=20401,
                     intervals=[59420,6603,7173])
        rows = [(-73196,'05D9 R F002 FF'),(-13776,'05D9 R F002 FF'),
                (-7173,'05D9 R F002 FF'),(0,'05D9 R F002 FA'),
                (904,'06DB W F002 85'),(934,'06E1 W F002 10'),
                (1665,'06F6 W F002 85'),(1691,'06FB W F002 10'),
                (4412,'06DB W F002 87'),(4442,'06E1 W F002 40'),
                (5173,'06F6 SEND 800180 F2'),(5173,'06F6 W F002 87'),
                (5199,'06FB W F002 40'),(12345,'0044 R F008 F2'),(20402,'05CC W F002 78')]
        log = '\n'.join(f'CPS1BUS 0 {(t+73196)*10**18//3579545} {event}' for t,event in rows)
        self.assertEqual(check_overrun_stop(log,trial,4),1)
        with self.assertRaisesRegex(ValueError,'before recovery'):
            check_overrun_stop(log.replace('F002 FF','F002 FE',1),trial,4)
        with self.assertRaisesRegex(ValueError,'scan duration'):
            check_overrun_stop(log,dict(trial,intervals=[59420,6604,7172],recovered=True),4)

    def test_overrun_stop_waits_for_latch_and_recovery_scan(self):
        trial = dict(voice=4,timing=[None,dict(clocks=27366,retry=1289,stop=44864)])
        rows = [(0,'05D9 R F002 F0'),(27336,'06DB W F002 85'),(27366,'06E1 W F002 80'),
                (28629,'06F6 SEND 800180 F2'),(28629,'06F6 W F002 85'),(28655,'06FB W F002 80'),
                (29475,'05D9 R F002 F8'),(35593,'05D9 R F002 F8'),(42546,'0044 R F008 F2'),
                (44852,'05CC W F002 40')]
        log = '\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in rows)
        self.assertEqual(check_overrun_stop(log,trial,1),-12)
        for bad in (log.replace('F008 F2','F008 25'),log.replace('F002 40','F002 08'),
                    log.replace('F002 F0','F002 F8')):
            with self.assertRaises(ValueError):
                check_overrun_stop(bad,trial,1)

    def test_group_stop_misses_first_latch(self):
        trial = dict(stopPhase='postLatch',timing=dict(pollToStop=30528,pollToRetry=1653))
        events = [(0,'05D9 R F002 FE'),(1653,'06FB W F002 10'),(13872,'0044 R F008 27'),
                  (13912,'0066 SEND 800180 F2'),(14350,'05D9 R F002 FF'),
                  (28203,'0044 R F008 F2'),(30509,'05CC W F002 08')]
        log = '\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in events)
        self.assertEqual(check_stop_load(log,trial),(28856,-19))
        for bad in (log.replace('F008 27','F008 F2'),log.replace('F008 F2','F008 27')):
            with self.assertRaisesRegex(ValueError,'latch boundary'):
                check_stop_load(bad,trial)

    def test_stop_after_last_retry(self):
        def log(delay):
            return '\n'.join(f'CPS1BUS 0 {t*10**18//3579545} {event}' for t,event in [
                (904,'06DB W F002 85'),(934,'06E1 W F002 10'),(1627,'06F6 W F002 85'),
                (1653,'06FB W F002 10'),(1653+delay,'0165 SEND 800180 F2'),
                (13872,'0044 R F008 F2'),(16207,'05CC W F002 08')])
        check_retry_stop(log(90),'complete')
        with self.assertRaises(ValueError):
            check_retry_stop(log(91),'complete')

    def test_joint_stop_checks_each_trigger_and_injection_slot(self):
        def event(clk, text):
            return f'CPS1BUS 0 {clk*10**18//3579545} {text}'
        rows = [event(0,'05D9 R F002 FC')]
        for start, sample, trigger in [(934,'85','10'),(2846,'86','20')]:
            rows += [event(start-30,'06DB W F002 '+sample),event(start,'06E1 W F002 '+trigger),
                     event(start+693,'06F6 W F002 '+sample),event(start+719,'06FB W F002 '+trigger)]
        rows.insert(7,event(3207,'0179 SEND 800180 F2'))
        rows += [event(13870,'0044 R F008 F2'),event(16192,'05CC W F002 18')]
        log = '\n'.join(rows)
        trial = dict(joint=True,returning=[1,2],timing=dict(pairs=[[934,1653],[2846,3565]],pollToStop=16192))
        with self.assertRaisesRegex(ValueError,'busy mask'):
            check_stop_load(log.replace('F002 FC','F002 F8'),trial)
        check_retry_stop(log,'middle',2,1)
        self.assertEqual(check_stop_load(log,trial),(12627,0))
        with self.assertRaises(ValueError):
            check_retry_stop(log,'middle',2,0)
        with self.assertRaises(ValueError):
            check_stop_load(log.replace(rows[2],event(935,'06E1 W F002 10')),trial)

    def test_retry_stop_distinguishes_host_write_from_latch_read(self):
        def event(clk, text):
            return f'CPS1BUS 0 {clk*10**18//3579545} {text}'
        rows = [event(0,'06DB W F002 85'),event(30,'06E1 W F002 10'),
                event(61,'0139 SEND 800180 F2'),event(720,'06F6 W F002 85'),
                event(749,'06FB W F002 10'),event(9000,'0044 R F008 F2')]
        check_retry_stop('\n'.join(rows),'first')
        for bad in [rows[:3]+[rows[-1]]+rows[3:5],rows[:2]+rows[3:],
                    rows[:2]+[event(800,'0139 SEND 800180 F2')]+rows[3:]]:
            with self.assertRaises(ValueError):
                check_retry_stop('\n'.join(bad),'first')

    def test_pending_stop_clears_saved_loop_and_preserves_music(self):
        trial = dict(early=False, voice=1, effect=True, looping=True, stopPending=True,
                     interruptBytes=400, expected=[[13,8]], endPC=[0x2400], ends=[12])
        rows = []
        for u in range(14):
            rows.append('CPS1BUS 0 0 00CA W D047 00')
            if u == 4:
                for addr, value in [('D050','01'),('D441','01'),('D444','01'),('D445','85'),('D446','10')]:
                    rows.append(f'CPS1BUS 0 0 0000 W {addr} {value}')
            if u == 7:
                rows.append('CPS1BUS 0 0 0000 W D441 0A')
            if u == 12:
                rows.append('FETCH 0579 2400 D200 0 0')
        rows.append('CPS1BUS 0 0 0044 R F008 F2')
        for addr in ['D050','D441','D444','D445','D446']:
            rows.append(f'CPS1BUS 0 0 0000 W {addr} 00')
        rows.append('CPS1BUS 0 0 0000 W F002 08')
        rows.extend(f'OKISTATUS {f} {15 if f <= 44 else 14 if f < 67 else 0}' for f in range(42,161))
        log = '\n'.join(rows)
        self.assertEqual(check_oki_track_end(log,trial),1)
        for invalid in (log.replace('F008 F2','F008 27'),log.replace('D445 00','D445 85'),log.replace('45 14','45 0'),
                        log.replace('99 0','99 1'),log+'\nCPS1BUS 0 0 0000 W F002 85'):
            with self.assertRaises(ValueError):
                check_oki_track_end(invalid,trial)

    def test_interrupted_loop_uses_first_idle_poll_after_last_nibble(self):
        trial = dict(voice=1, interruptBytes=400, lengths=[2048]*5)
        rows = []
        def bus(tick, event):
            fraction = (tick*10**18+7574)//7575
            rows.append(f'CPS1BUS {fraction//10**18} {fraction%10**18} {event}')
        for update in range(104):
            bus(update*125, '00E3 W D01C 00')
            tick = update*125
            if update in (14,47,80):
                for t, status in [(tick-1,'F1'),(tick,'F0')]:
                    bus(t, '0055 R F008 00')
                    bus(t, '077B R F002 '+status)
            if update == 7:
                bus(14*125-800, '07A1 W F002 10')
            elif update in (14,47):
                bus(tick+29, '07A1 W F002 10')
        log = '\n'.join(rows)
        self.assertEqual(interrupted_returns200(log,trial),[14,47,80])
        for invalid in [log.replace('F002 F1','F002 F0'),log.replace('F002 F0','F002 F1')]:
            with self.assertRaises(ValueError):
                interrupted_returns200(invalid,trial)

    def test_timer_phase_and_stop_are_checked_separately(self):
        rows = ['CPS1BUS 0 0 00CA W D047 00'] * 18
        rows += ['CPS1BUS 0 0 05D9 R F002 F0', 'CPS1BUS 0 0 00CA W D047 00',
                 'CPS1BUS 0 1 0000 W F000 14', 'CPS1BUS 0 2 0000 W F001 15',
                 f'CPS1BUS 0 {13928*10**18//3579545} 06E1 W F002 40']
        rows += ['CPS1BUS 0 0 00CA W D047 00'] * 11
        rows += ['CPS1BUS 0 192300000000000000 05D9 R F002 F4',
                 'CPS1BUS 0 0 00CA W D047 00', 'CPS1BUS 0 0 06BD W F002 20']
        trial = dict(work=3934, lengths=[301,600,714,2350])
        log = '\n'.join(rows)
        self.assertEqual(check_timer_edge_lfo(log, trial, 13358), (13928,1427,True))
        with self.assertRaises(ValueError):
            check_timer_edge_lfo(log, trial, 13360)
        with self.assertRaises(ValueError):
            check_timer_edge_lfo('\n'.join(rows[:-1]), trial, 13358)

    def test_separate_voice_polls(self):
        rows = []
        for tick in range(43):
            rows.append('CPS1BUS 0 0 00CA W D047 00')
            for voice, due in enumerate([21,24,30,42]):
                if tick in (0,6,18,due):
                    rows.append(f'CPS1BUS 0 {tick*10**15} 05D9 R F002 F0')
                    rows.append(f'CPS1BUS 0 {tick*10**15} 06E1 W F002 {1<<voice:X}0')
        trial = dict(rhythm=[[n,5] for n in range(1,5)], lengths=[10]*4)
        log = '\n'.join(rows)
        check_rhythm_lfo(log,trial)
        for invalid in (log.replace('F002 F0','F002 FF'), '\n'.join(rows[:-1])):
            with self.assertRaises(ValueError):
                check_rhythm_lfo(invalid,trial)

    def test_mixed_stops_use_elapsed_ticks_at_last_poll(self):
        rows = []
        for ms,mask in [(0,0),(5,5),(10,4)]:
            rows.append(f'CPS1BUS 0 {ms*10**15} 05D9 R F002 F{mask:X}')
            rows.extend(f'CPS1BUS 0 {ms*10**15} 06E1 W F002 {1<<i:X}0' for i in range(4))
        trial = dict(boundaryAttack=2, priorMask=5, busyMask=4, lengths=[19,1,20,1])
        log = '\n'.join(rows)
        check_repeat_lfo(log,trial)
        with self.assertRaises(ValueError):
            check_repeat_lfo(log,dict(trial,lengths=[20,1,20,1]))

    def test_second_poll_after_idle_restart(self):
        rows = []
        for mask in (0,0,10):
            rows.append(f'CPS1BUS 0 0 05D9 R F002 F{mask:X}')
            rows.extend(f'CPS1BUS 0 0 06E1 W F002 {1<<i:X}0' for i in range(4))
        trial = dict(boundaryAttack=2, busyMask=10, delay=4)
        log = '\n'.join(rows)
        check_repeat_lfo(log, trial)
        for invalid in (log.replace('FA','F0'), '\n'.join(rows[:-1])):
            with self.assertRaises(ValueError):
                check_repeat_lfo(invalid, trial)

    def test_last_poll_and_first_triggers(self):
        rows = ['CPS1BUS 0 %d 06E1 W F002 %02X' % (i*10**15, 16 << i) for i in range(4)]
        rows += ['CPS1BUS 0 4000000000000000 05D9 R F002 FF',
                 'CPS1BUS 0 5000000000000000 05D9 R F002 F5',
                 'CPS1BUS 0 6000000000000000 06E1 W F002 10']
        trial = dict(edge=dict(pollTicks=[37,30,22,15], nominalMask=0), busyMask=5)
        log = '\n'.join(rows)
        self.assertEqual(check_edge_lfo(log,trial), 2)
        for invalid in (log.replace('F5','F4'), log.replace('500000','600000'), '\n'.join(rows[:-1])):
            with self.assertRaises(ValueError):
                check_edge_lfo(invalid,trial)


class Retry425Test(unittest.TestCase):
    def test_separate_updates_and_sample_selection(self):
        log = '\n'.join(f'CPS1BUS 0 {t*279365114840} {pc} W {port} {data}'
                        for t,pc,port,data in [
                            (0,'00CA','D047','00'),(1,'06DB','F002','81'),
                            (31,'06E1','F002','10'),(587,'06F6','F002','81'),
                            (613,'06FB','F002','10'),(57000,'00CA','D047','01'),
                            (57001,'06DB','F002','82'),(57031,'06E1','F002','20'),
                            (57587,'06F6','F002','82'),(57613,'06FB','F002','20')])
        self.assertEqual(check_retry425(log,[[1,582],[2,582]],[]),0)
        commands=[[0,129],[0,16]]*2+[[1,130],[1,32]]*2
        batch=dict(elapsed=[[582],[582]],okiUpdates=commands)
        self.assertEqual(preview_offsets(log,batch),[0,0])
        with self.assertRaisesRegex(ValueError,'OKI command 4'):
            preview_offsets(log.replace('06DB W F002 82','06DB W F002 83'),batch)

    def test_joint_loop_return_checks_each_trigger_from_one_poll(self):
        setup = [[0x85,16<<v]*2 for v in range(4)]
        setup += [[8<<v]+[0x86+v,16<<v]*2 for v in range(4)]
        lines = [f'CPS1BUS 0 0 06DB W F002 {v:02X}' for group in setup for v in group]
        lines.append('CPS1BUS 0 0 05D9 R F002 FA')
        starts = []
        for voice,clocks in [(1,934),(3,4290)]:
            commands = [0x85,16<<(voice-1)]*2
            starts.append(dict(voice=voice,commands=commands,clocks=clocks,retry=clocks+719))
            for value,t in zip(commands,[clocks-30,clocks,clocks+693,clocks+719]):
                lines.append(f'CPS1BUS 0 {t*279365114840} 06E1 W F002 {value:02X}')
        log = '\n'.join(lines)
        check_joint425(log,range(4),[(5,starts)])
        starts[1]['clocks']-=468
        with self.assertRaisesRegex(ValueError,'trigger clocks'):
            check_joint425(log,range(4),[(5,starts)])

    def test_loop_work_checks_poll_offset_and_retry_independently(self):
        trial=dict(voice=2,timing={65:dict(clocks=2305,retry=719)})
        lines=['CPS1BUS 0 0 05D9 R F002 F0']*65
        for pc,value,c in [('06DB','85',2275),('06E1','20',2305),('06F6','85',2998),('06FB','20',3024)]:
            lines.append(f'CPS1BUS 0 {c*279365114840} {pc} W F002 {value}')
        log='\n'.join(lines)
        self.assertEqual(check_loop_work425(log,trial),1)
        for key in ('clocks','retry'):
            trial['timing'][65][key]+=1
            with self.assertRaisesRegex(ValueError,key):
                check_loop_work425(log,trial)
            trial['timing'][65][key]-=1

    def test_loop_work_checks_music_order_and_stop(self):
        music=[8,129,16,129,16]
        trial=dict(voice=2,oki=1,timing={65:dict(clocks=10816,retry=719)},music={'65':music},offsets={'65':len(music)})
        polls=['CPS1BUS 0 0 05D9 R F002 F1']*65
        bgm=[f'CPS1BUS 0 0 {pc} W F002 {v:02X}' for pc,v in
             zip(['06BD','06DB','06E1','06F6','06FB'],music)]
        effect=[f'CPS1BUS 0 {c*279365114840} {pc} W F002 {v}' for pc,v,c in [
            ('06DB','85',10786),('06E1','20',10816),('06F6','85',11509),('06FB','20',11535)]]
        self.assertEqual(check_loop_work425('\n'.join(polls+bgm+effect),trial),1)
        for bad in [effect+bgm,bgm[1:]+effect,bgm+effect[:-1]]:
            with self.assertRaisesRegex(ValueError,'bytes'):
                check_loop_work425('\n'.join(polls+bad),trial)

    def test_loop_return_between_two_music_tracks(self):
        music=[129,16,129,16,129,64,129,64]
        trial=dict(voice=2,timing={65:dict(clocks=3537,retry=1451)},music={'65':music},offsets={'65':4})
        polls=['CPS1BUS 0 0 05D9 R F002 F0']*65
        def group(v,t,gap):
            return [f'CPS1BUS 0 {c*279365114840} {pc} W F002 {d:02X}' for pc,d,c in zip(
                ['06DB','06E1','06F6','06FB'],[133 if v==2 else 129,16<<(v-1)]*2,
                [t-30,t,t+gap-26,t+gap])]
        a,b,c=group(1,934,719),group(2,3537,1451),group(3,6000,719)
        self.assertEqual(check_loop_work425('\n'.join(polls+a+b+c),trial),1)
        for wrong in (b+a+c,a+c+b):
            with self.assertRaisesRegex(ValueError,'bytes'):
                check_loop_work425('\n'.join(polls+wrong),trial)

    def test_song_shift_rejects_wrong_fm_phase_and_poll_origin(self):
        trial=dict(voice=1,songFrame=35,sendFrame=57,shift=1,origin=1,
                   manualPoll=88,overloaded=True,timing={i:dict(interval=0) for i in range(1,62)})
        polls=['CPS1BUS 0 0 05D9 R F002 F0']*62
        for position,error in [(4,'FM write count'),(3,'BGM origin')]:
            # The first scan belongs to an older request, before the latch.
            fm='CPS1BUS 0 0 06A0 W F000 20'
            lines=polls[:1]+[fm,'CPS1BUS 0 0 0044 R F008 01']
            for i,line in enumerate(polls,1):
                lines.append(line)
                if i==position:
                    lines.extend([fm]*176)
                if i>=15 and (i-15)%4==0:
                    lines.extend([fm]*(56 if (i-15)%8==0 else 8))
            with self.assertRaisesRegex(ValueError,error):
                check_loop_work425('\n'.join(lines),trial,check_busy=True)

    def test_shifted_probe_requires_command_latch_before_trigger(self):
        trial=dict(voice=1,sendFrame=46,manualPoll=63,latch=100,overloaded=True,
                   timing={62:dict(interval=1000,busy=False)})
        polls=['CPS1BUS 0 0 05D9 R F002 F0']*62
        for extra in [[], ['CPS1BUS 0 200000000000000 0044 R F008 25']]:
            lines=polls+extra+['CPS1BUS 0 279365114840000 05D9 R F002 F0']
            with self.assertRaisesRegex(ValueError,'latch phase'):
                check_loop_work425('\n'.join(lines),trial,check_busy=True)

    def test_sparse_probe_checks_fm_order_and_values_with_timer_writes(self):
        trial=dict(voice=1,shift=3,fmWrites=[[40,14,48,0]])
        poll='CPS1BUS 0 0 05D9 R F002 F0'
        for actual,index in [([(48,0),(40,14)],1), ([(40,14),(48,1)],2)]:
            lines=[poll]
            for reg,value in [(0x14,0x15),*actual]:
                lines.extend([f'CPS1BUS 0 0 06A0 W F000 {reg:02X}',
                              f'CPS1BUS 0 0 06A6 W F001 {value:02X}'])
            with self.assertRaisesRegex(ValueError,f'Poll 1 FM write {index}:'):
                check_loop_work425('\n'.join(lines+[poll]),trial)

    def test_rhythm_probe_rejects_early_idle_and_missed_restart(self):
        trial=dict(voice=1,timing={65:dict(busy=False),66:dict(busy=False)})
        setup=['CPS1BUS 0 0 05D9 R F002 F0']*64+['CPS1BUS 0 0 06E1 W F002 10']
        for us,error in [(16000,'sample end'),(17000,'restart disagrees')]:
            lines=setup+[f'CPS1BUS 0 {us*10**12} 05D9 R F002 F0']*3
            with self.assertRaisesRegex(ValueError,error):
                check_loop_work425('\n'.join(lines),trial,check_busy=True)

    def test_rhythm_probe_rejects_wrong_prediction_and_full_idle_iteration(self):
        setup=['CPS1BUS 0 0 05D9 R F002 F0']*64+['CPS1BUS 0 0 06E1 W F002 10']
        lines=setup+[f'CPS1BUS 0 {n*14336*279365114840} 05D9 R F002 F1' for n in (1,2,3)]
        trial=dict(voice=1,timing={65:dict(busy=False),66:dict(busy=True,interval=14336+42)})
        with self.assertRaisesRegex(ValueError,'predicted busy'):
            check_loop_work425('\n'.join(lines),trial,check_busy=True)
        trial['timing'][65]['busy']=True
        with self.assertRaisesRegex(ValueError,'interval'):
            check_loop_work425('\n'.join(lines),trial,check_busy=True)

    def test_fade_direction_moves_trigger_by_one_clock(self):
        lines=[]
        for t in (746,1252):
            lines.extend(['CPS1BUS 0 0 00A0 W D000 80','CPS1BUS 0 0 05D9 R F002 F0',
                          'CPS1BUS 0 0 00CD R D038 FF'])
            for pc,data,c in [('06DB','85',t-30),('06E1','10',t),('06F6','85',t+693),('06FB','10',t+719)]:
                lines.append(f'CPS1BUS 0 {c*279365114840} {pc} W F002 {data}')
        log='\n'.join(lines)
        self.assertEqual(check_loop_fade425(log,'solo',0xf8),(1,1))
        with self.assertRaisesRegex(ValueError,'clocks'):
            check_loop_fade425(log,'solo',0xf9)
        with self.assertRaisesRegex(ValueError,'retry'):
            check_loop_fade425(log.replace('06F6 W F002 85','06F6 W F002 86'),'solo',0xf8)

    def test_loop_phase_uses_ram_counter_across_wrap(self):
        lines = []
        for n in range(110):
            counter = (n-108)&255
            lines.append(f'CPS1BUS 0 0 00A0 W D000 {counter:02X}')
            lines.append(f'CPS1BUS 0 0 05D9 R F002 {254 if n==108 else 255:02X}')
            if counter%4==0:
                for addr in ('D040','D041','D046','D047'):
                    lines.append(f'CPS1BUS 0 0 00BD W {addr} 00')
                lines.append('CPS1BUS 0 0 00CD R D038 00')
            if n==108:
                for pc,data,t in [('06DB','85',1062),('06E1','10',1092),('06F6','85',1785),('06FB','10',1811)]:
                    lines.append(f'CPS1BUS 0 {t*279365114840} {pc} W F002 {data}')
        log = '\n'.join(lines)
        self.assertEqual(check_loop_phase425(log),[1,0,0,0])
        with self.assertRaisesRegex(ValueError,'active fade'):
            check_loop_phase425(log.replace('D038 00','D038 01'))
        with self.assertRaisesRegex(ValueError,'phase 0'):
            check_loop_phase425(log.replace(str(1092*279365114840),str(934*279365114840)))

    def test_joint_repeat_shift_is_specific_to_the_observed_scan(self):
        lines = ['CPS1BUS 0 0 05D9 R F002 FF']*339
        starts = []
        for mask,voices in [(3,[(1,1092),(2,3004)]),(12,[(3,3822),(4,5734)])]:
            lines.append(f'CPS1BUS 0 0 05D9 R F002 {255^mask:02X}')
            for voice,t in voices:
                commands = [0x85,16<<(voice-1)]*2
                starts.append(dict(voice=voice,commands=commands))
                for pc,value,c in zip(('06DB','06E1','06F6','06FB'),commands,(t-30,t,t+693,t+719)):
                    lines.append(f'CPS1BUS 0 {c*279365114840} {pc} W F002 {value:02X}')
        log = '\n'.join(lines)
        check_joint_repeats425(log,[(15,starts)])
        with self.assertRaisesRegex(ValueError,'repeat writes'):
            check_joint_repeats425(log.replace(str(1092*279365114840),str(934*279365114840)),[(15,starts)])

    def test_saved_loop_change_without_an_audio_write(self):
        log = '\n'.join(f'CPS1BUS 0 0 {pc} W {port} {value}' for pc,port,value in [
            ('00CA','D047','00'), ('0347','D464','02'),
            ('034A','D465','87'), ('034D','D466','40')])
        batch=dict(resumeLoop=[3,400],savedWrites=[[0,2,135,64]],priorities=[],elapsed=[])
        self.assertEqual(preview_offsets(log,batch),[])
        with self.assertRaisesRegex(ValueError,'Saved loop writes'):
            preview_offsets(log.replace('D465 87','D465 85'),batch)

    def test_attack_update_independent_of_write_gap(self):
        log = '\n'.join(['CPS1BUS 0 0 00CA W D047 00', 'CPS1BUS 0 1 00CA W D047 01',
                         'CPS1BUS 0 2 06E1 W F002 10', 'CPS1BUS 0 3 06FB W F002 10'])
        self.assertEqual(preview_offsets(log,dict(elapsed=[[0]],attackUpdates=[1])),[0])
        with self.assertRaisesRegex(ValueError,'Attack 1 at update 1'):
            preview_offsets(log,dict(elapsed=[[0]],attackUpdates=[0]))

    def test_key_order_on_the_same_update(self):
        log = '\n'.join(['CPS1BUS 0 0 00CA W D047 00', 'CPS1BUS 0 1 0000 W F000 08',
                         'CPS1BUS 0 2 0000 W F001 00', 'CPS1BUS 0 3 0000 W F001 78'])
        batch = dict(elapsed=[],keyUpdates=[[0,0],[0,120]])
        self.assertEqual(preview_offsets(log,batch),[])
        batch['keyUpdates'].reverse()
        with self.assertRaisesRegex(ValueError,'YM2151 key write 0'):
            preview_offsets(log,batch)

    def test_table_boundary_counts_all_channels_and_skips_retry(self):
        log = '\n'.join(f'CPS1BUS 0 0 {pc} W {port} {value}' for pc,port,value in [
            ('00CA','D047','00'), ('06E1','F002','10'), ('06FB','F002','10'),
            ('0000','F000','08'), ('0000','F001','78'), ('0000','F001','79'),
            ('00CA','D047','01'), ('06E1','F002','10'), ('06FB','F002','10'), ('0000','F001','00')])
        batch=dict(elapsed=[[0],[0]],attackUpdates=[0,1],keyUpdates=[[0,120],[0,121],[1,0]])
        self.assertEqual(preview_offsets(log,batch),[0,0])

    def test_adjacent_slots(self):
        log = '\n'.join(f'CPS1BUS 0 {t*279365114840} {pc} W F002 {data}'
                        for t,pc,data in [(0,'06E1','10'),(582,'06FB','10'),
                                          (2445,'06E1','20'),(3027,'06FB','20')])
        retries = [[1,582],[2,582]]
        self.assertEqual(check_retry425(log,retries,[[2,1863]]),0)
        with self.assertRaisesRegex(ValueError,'inter-slot'):
            check_retry425(log,retries,[[2,1864]])

    def test_skipped_slots_with_two_interrupts(self):
        events = [(0,'06E1','F002','10'),(582,'06FB','F002','10')]
        events.extend((t,'003E','F000',reg) for t,reg in
                      enumerate(['10','11','14']*2,600))
        start = 582 + 4529 + 2*570
        events.extend([(start,'06E1','F002','80'),(start+582,'06FB','F002','80')])
        log = '\n'.join(f'CPS1BUS 0 {t*279365114840} {pc} W {port} {value}'
                        for t,pc,port,value in events)
        self.assertEqual(check_retry425(log,[[1,582],[8,582]],[[8,4529]]),2)

    def test_preview_keeps_unpredicted_interrupt_in_residual(self):
        log = '\n'.join(f'CPS1BUS 0 {t*279365114840} {pc} W F002 {data}'
                        for t,pc,data in [(0,'06E1','10'),(582,'06FB','10'),
                                          (4348,'06E1','40'),(4930,'06FB','40')])
        self.assertEqual(preview_offsets(log,{'elapsed':[[582,3778,4360]]}),[0,570,570])
        with self.assertRaises(ValueError):
            preview_offsets(log,{'elapsed':[[582]]})

    def test_busy_slot(self):
        log = '\n'.join(f'CPS1BUS 0 {t*279365114840} {pc} W F002 {data}'
                        for t,pc,data in [(0,'06E1','10'),(582,'06FB','10'),
                                          (2329,'06BD','10'),(2489,'06E1','20'),
                                          (3071,'06FB','20')])
        expected = ([[1,582],[2,582]],[[2,1747]],[[2,160]])
        self.assertEqual(check_retry425(log,*expected),0)
        for bad in (log.replace('06BD W F002 10','06BD W F002 08'),
                    log.replace(str(2489*279365114840),str(2490*279365114840)),
                    log.split('06E1 W F002 20')[0].rsplit('CPS1BUS',1)[0]):
            with self.assertRaisesRegex(ValueError,'Stop'):
                check_retry425(bad,*expected)

    def test_timer_service(self):
        log = '\n'.join([
            'CPS1BUS 0 0 06E1 W F002 10',
            *[f'CPS1BUS 0 {i*279365114840} 003E W F000 {reg}'
              for i,reg in enumerate(('10','11','14'),1)],
            f'CPS1BUS 0 {8353*279365114840} 06FB W F002 10',
        ])
        expected = [[1,7783]]
        self.assertEqual(check_retry425(log,expected),1)
        for bad in (log.replace('F000 11','F000 12'),log[:-2]+'20',
                    log.replace(str(8353*279365114840),str(8354*279365114840))):
            with self.assertRaises(ValueError):
                check_retry425(bad,expected)


class Loop200Test(unittest.TestCase):
    trial = dict(voice=1, lengths=[11], expected=[8,129,16], repeat=[129,16])

    def capture(self, delay=183, gap=17, busy=False, irq=False):
        lines = []

        def event(cycle, pc, access, port, value):
            lines.append(f'CPS1BUS 0 {cycle*279365114840} {pc} {access} {port} {value}')

        for start in (0,15000,30000):
            event(start,'0055','R','F008','25')
            if start:
                event(start+100,'077B','R','F002','F1' if busy else 'F0')
                if irq:
                    event(start+160,'003E','R','F001','01')
            else:
                event(100,'036A','W','F002','08')
            event(start+100+delay,'079D','W','F002','81')
            event(start+100+delay+gap,'07A1','W','F002','10')
            for offset in (1000,1200,1400):
                event(start+offset,'077B','R','F002','F1')
        return '\n'.join(lines)

    def test_normal_and_interrupted_restarts(self):
        self.assertEqual(check_loop200(self.capture(),self.trial),(11,2,0,[]))
        self.assertEqual(check_loop200(self.capture(delay=738,irq=True),self.trial),(11,2,2,[]))

    def test_reject_busy_restart_or_wrong_cycles(self):
        for change in (dict(busy=True),dict(delay=184),dict(gap=18),dict(delay=738)):
            with self.subTest(change=change), self.assertRaises(ValueError):
                check_loop200(self.capture(**change),self.trial)

    def test_report_clock_difference_separately(self):
        result = check_loop200(self.capture(),dict(self.trial,lengths=[200]))
        self.assertEqual(len(result[3]),2)


class ConcurrentLoopTest(unittest.TestCase):
    trial = dict(voices=[4,3,2,1], repeat=[129,16,130,32,131,64,132,128])

    def capture(self, timer_b=False):
        lines = []

        def emit(cycle, event):
            lines.append(f'CPS1BUS 0 {cycle*279365114840} {event}')

        for i in range(4):
            emit(i*100,f'07A1 W F002 {16 << i:02X}')
        for start in (1000,6000):
            emit(start,'0055 R F008 26')
            for i in range(4):
                t = start+100+1000*i
                emit(t,f'077B R F002 {240+(1<<i)-1:02X}')
                if timer_b and i == 1:
                    emit(t+30,'003E R F001 02')
                    emit(t+340,'0055 R F008 26')
                    t += 429
                emit(t+183,f'079D W F002 {129+i:02X}')
                if i == 3:
                    emit(t+190,'003E R F001 01')
                emit(t+(755 if i == 3 else 200),f'07A1 W F002 {16<<i:02X}')
        return '\n'.join(lines)

    def test_irq_between_select_and_trigger(self):
        self.assertEqual(check_concurrent200(self.capture(),self.trial),(8,8,0,2,0))

    def test_timer_b_does_not_reset_voice_index(self):
        trial = dict(self.trial,fm=True)
        log = self.capture(timer_b=True)
        self.assertEqual(check_concurrent200(log,trial),(8,8,2,2,0))
        with self.assertRaisesRegex(ValueError,'delay'):
            check_concurrent200(log.replace('003E R F001 02','003E R F001 01'),trial)

    def test_missing_fm_load_is_rejected(self):
        with self.assertRaisesRegex(ValueError,'key-on counts'):
            check_concurrent200(self.capture(),dict(self.trial,fm=True),{})

    def test_reject_missing_irq_wrong_voice_and_music_stop_on_effect(self):
        for old,new in [('003E R F001 01','003E R F001 02'),
                        ('079D W F002 82','079D W F002 83'),
                        ('077B R F002 F0','088C W F002 08')]:
            with self.subTest(change=new), self.assertRaises(ValueError):
                check_concurrent200(self.capture().replace(old,new,1),self.trial)


class Loop425Test(unittest.TestCase):
    def capture(self,early=False,gap=719):
        rows=[]
        def emit(t,pc,op,data):
            rows.append(f'CPS1BUS 0 {t*279365114840} {pc} {op} F002 {data:02X}')
        for scan in range(4):
            base=scan*14336
            emit(base,'05D9','R',240)
            if scan in (0,1 if early else 2):
                for i in range(4):
                    t=base+900+1500*i
                    emit(t-30,'06DB','W',133)
                    emit(t,'06E1','W',16<<i)
                    emit(t+gap-26,'06F6','W',133)
                    emit(t+gap,'06FB','W',16<<i)
        return '\n'.join(rows)

    def test_skip_idle_after_start(self):
        self.assertEqual(check_loop425(self.capture()),(3,4,4))

    def test_reject_early_start_and_wrong_retry(self):
        for log in (self.capture(True),self.capture(gap=718),
                    self.capture().replace('06F6 W F002 85','06F6 W F002 86',1)):
            with self.assertRaises(ValueError):
                check_loop425(log)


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


class BoundaryTests(unittest.TestCase):
    def test_each_fetch_needs_its_own_bank_write(self):
        trace = 'CPS1BUS 0 0 0578 W F004 01\nCPS1BUS 0 1 0579 R 8000 17'
        self.assertEqual(bank_reads(trace, 'sf2ce'), [(1, 0x8000, 23)])
        with self.assertRaisesRegex(ValueError, 'Missing bank'):
            bank_reads(trace+'\nCPS1BUS 0 2 0579 R 8001 20', 'sf2ce')

    def test_last_fade_update_and_first_inactive_scan(self):
        def event(clocks, details):
            return f'CPS1BUS 0 {round(clocks*10**18/3579545)} {details}'

        rows = []
        for update in range(82):
            rows.append(event(0, '05D9 R F002 00'))
            rows.append(event(100, '00D0 R D038 '+('FF' if update < 81 else '00')))
            if update == 80:
                rows.append(event(200, '00E2 W D038 00'))
            cost = 808 if update < 80 else 830 if update == 80 else 648
            rows.append(event(cost, '0CDA R D440 00'))
        self.assertEqual(check_fade_boundary('\n'.join(rows), 0xf8, 255), 81)
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            check_fade_boundary('\n'.join(rows[:-3]), 0xf8, 255)
        rows[-4] = event(808, '0CDA R D440 00')
        with self.assertRaisesRegex(ValueError, '808 vs 830'):
            check_fade_boundary('\n'.join(rows), 0xf8, 255)


if __name__ == '__main__':
    unittest.main()
