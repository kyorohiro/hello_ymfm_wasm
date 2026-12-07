# SPDX-License-Identifier: BSD-3-Clause
"""Build a local trace probe from the Analyzer's pinned MIT source archive."""
from pathlib import Path
import hashlib
import subprocess
import tarfile
import tempfile

here = Path(__file__).resolve().parent
root = here.parents[1]
rev = 'b64903f0fde8104d0796546b96859e9f682311b7'
archive = root / f'build/nds-2sf/skyemu-{rev}.tar.gz'
if hashlib.sha256(archive.read_bytes()).hexdigest() != '219841cf0239ad219d7d1d5b4b1d177dfbdd2e82ecf056dc57dfb3a7a4886a7e':
    raise ValueError('Unexpected SkyEmu archive')
out = root / 'build/mp2k-reference/fifo-probe'
out.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    stage = Path(tmp)
    with tarfile.open(archive) as source:
        for name in ('gba.h', 'arm7.h', 'shared.h', 'sb_types.h', 'gba_bios.h'):
            (stage / name).write_bytes(source.extractfile(f'SkyEmu-{rev}/src/{name}').read())
    header = stage / 'gba.h'
    text = header.read_text()
    for anchor, event in [
        ('gba->audio.fifo[fifo].data[gba->audio.fifo[fifo].write_ptr]= data;', "record_event(gba->rtc.total_clocks_ticked, 'W', fifo, data);"),
        ('gba->audio.fifo[i].read_ptr=(gba->audio.fifo[i].read_ptr+1)&0x1f;', "record_event(gba->rtc.total_clocks_ticked, 'R', i, gba->audio.fifo[i].data[gba->audio.fifo[i].read_ptr]);"),
    ]:
        if text.count(anchor) != 1:
            raise ValueError('SkyEmu FIFO instrumentation point changed')
        text = text.replace(anchor, anchor + '\n' + event)
    anchor = 'return gba_read8((gba_t*)user_data,address);'
    if text.count(anchor) != 1:
        raise ValueError('SkyEmu CPU byte read instrumentation point changed')
    text = text.replace(anchor, 'record_sample_read(address); ' + anchor)
    for anchor, replacement in [
        ('if(address_u32== GBA_IE){',
         'if ((trace_square==3 || mixed_wave || (trace_groups && gain_chip==3)) && address_u32>=GBA_WAVE_RAM && address_u32<GBA_WAVE_RAM+16) for(unsigned i=0;i<4;i++) if ((word_mask>>(8*i))&255) record_square(gba->rtc.total_clocks_ticked,address_u32+i,(word_data>>(8*i))&255); if(address_u32== GBA_IE){'),
        ('channels[2] = (dat-wav_offset)/8.;',
         'channels[2] = (dat-wav_offset)/8.; record_wave_sample(seq->active[2],audio->curr_wave_sample,(int)(channels[2]*8));'),
        ('channels[3] = ((seq->lfsr4 & 1) * 2.-1.)*v[3];',
         'channels[3] = ((seq->lfsr4 & 1) * 2.-1.)*v[3]; record_noise(seq->active[3],seq->volume[3],seq->lfsr4&1);'),
        ('float r = channels[i]*chan_r[i];',
         'float r = channels[i]*chan_r[i]; record_psg_stereo(i,l,r);'),
        ('if(address_u32==GBA_SOUNDCNT_L){',
         'if(address_u32==GBA_SOUNDCNT_L){ if(word_mask&0xff00) record_square(gba->rtc.total_clocks_ticked,0x04000081,word_data>>8);'),
        ('channels[1] = sb_bandlimited_square(seq->chan_t[1],duty2,sample_delta_t*freq_hz[1])*v[1];',
         'channels[1] = sb_bandlimited_square(seq->chan_t[1],duty2,sample_delta_t*freq_hz[1])*v[1]; record_square_output(channels[0],SE_AUDIO_SAMPLE_RATE,seq->active[0] ? seq->volume[0] : 0,seq->frequency[0],seq->active[1] ? seq->volume[1] : 0); record_square2_edges(channels[1],SE_AUDIO_SAMPLE_RATE);'),
        ('uint8_t data =gba_audio_process_byte_write',
         'record_square(gba->rtc.total_clocks_ticked,address_u32+i,SB_BFE(word_data,i*8,8)); uint8_t data =gba_audio_process_byte_write'),
        ('return gba_read8((gba_t*)user_data,address);',
         'uint8_t value=gba_read8((gba_t*)user_data,address); record_lookup(address,value,1); return value;'),
        ('uint32_t value = gba_read32((gba_t*)user_data,address);',
         'uint32_t value = gba_read32((gba_t*)user_data,address); record_lookup(address,value,4);'),
        ('gba_dma_write32((gba_t*)user_data,address,data);',
         'record_pitch_write(address,data); gba_dma_write32((gba_t*)user_data,address,data);'),
    ]:
        if text.count(anchor) != 1:
            raise ValueError('SkyEmu pitch instrumentation point changed')
        text=text.replace(anchor,replacement)
    for anchor, event in [
        ('gba_dma_write32((gba_t*)user_data,address,data);', 'deadline_store(address,4,data);'),
        ('gba_dma_write16((gba_t*)user_data,address,data);', 'deadline_store(address,2,data);'),
        ('gba_store8((gba_t*)user_data,address,data);', 'deadline_store(address,1,data);'),
        ('uint32_t data = gba_read32(gba,src_addr);',
         'deadline_dma(src_addr,dst);'),
        ('gba->dma[i].latched_transfer = gba_read32(gba,src_addr);',
         'deadline_dma(src_addr,dst_addr);'),
    ]:
        if text.count(anchor) != 1:
            raise ValueError('SkyEmu deadline instrumentation point changed')
        text = text.replace(anchor, 'if (deadline_length) {' + event + '} ' + anchor)
    for anchor, call in [
        ('uint32_t data = gba_read32(gba,src_addr);', 'deadline_word(src_addr,dst,data);'),
        ('gba->dma[i].latched_transfer = gba_read32(gba,src_addr);',
         'deadline_word(src_addr,dst_addr,gba->dma[i].latched_transfer);'),
    ]:
        if text.count(anchor) != 1:
            raise ValueError('SkyEmu DMA data instrumentation point changed')
        text = text.replace(anchor, anchor + ' if (deadline_bytes) {' + call + '}')
    anchor = 'if(size<28){'
    if text.count(anchor) != 1:
        raise ValueError('SkyEmu FIFO acceptance point changed')
    text = text.replace(anchor, 'if (deadline_bytes) deadline_push(fifo,data,size<28); ' + anchor)
    header.write_text(text)
    subprocess.run(['cc', '-std=gnu11', '-O2', '-w', '-fwrapv', '-fno-strict-aliasing', '-I', tmp,
                    str(here / 'probe.c'), '-lm', '-o', str(out)], check=True)
print(out)
