// SPDX-License-Identifier: BSD-3-Clause
#include "tetorica/mp2k_tracks.h"
#include <stdio.h>
#include <stdlib.h>

int main(int argc,char **argv) {
    if (argc!=9) return 2;
    int target=atoi(argv[1]),speed=atoi(argv[2]),depth=atoi(argv[3]);
    int delay=atoi(argv[4]),pan=atoi(argv[5]);
    int frames=atoi(argv[6]), master=atoi(argv[7]), volume=atoi(argv[8]);
    if (frames!=224 && frames!=176) return 2;
    int8_t wave[3]={127,127,127},a[224],b[224];
    mp2k_tracks *p=mp2k_tracks_create(0,frames,48000,2);
    if (!p || !mp2k_tracks_pcm_program(p,0,wave,2,0,255,255,255,0)) return 3;
    mp2k_tracks_set_pcm_master(p,master);
    mp2k_tracks_player_pcm_gain(p,0,0,volume,pan);
    if (target==1) mp2k_tracks_player_pcm_volume_lfo(p,0,0,speed,depth,delay);
    if (target==2) mp2k_tracks_player_pcm_pan_lfo(p,0,0,speed,depth,delay);
    if (target==0) mp2k_tracks_player_pcm_lfo(p,0,0,speed,depth);
    for (int frame=0;frame<72;frame++) {
        if (frame==0 || frame==48) mp2k_tracks_player_pcm_note_on(p,0,0,60,127,8);
        if (frame==24) mp2k_tracks_player_pcm_gain(p,0,0,volume,32);
        if (frame==32) mp2k_tracks_player_note_off(p,0,0,60);
        if (!mp2k_tracks_pcm_render(p,frames,a,b)) return 4;
        fwrite(a,1,frames,stdout);
        fwrite(b,1,frames,stdout);
    }
    mp2k_tracks_destroy(p);
    return 0;
}
