"""Render original MIDI tracks to Ogg using a locally installed General MIDI SoundFont."""
import ctypes as c,struct,json,subprocess,hashlib
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
b=Path('public/game/music.glb').read_bytes();n=struct.unpack_from('<I',b,8)[0];entries=[]
out=Path('public/music');out.mkdir(exist_ok=True)
for i in range(n):
 flags,off,size,name=struct.unpack_from('<III16s',b,12+i*28);name=name.split(b'\0')[0].decode();entries.append((name,b[off:off+size]))
lib=c.CDLL('libfluidsynth.so.3');P=c.c_void_p;I=c.c_int;S=c.c_char_p
for name,ret,args in [('new_fluid_settings',P,[]),('fluid_settings_setnum',I,[P,S,c.c_double]),('fluid_settings_setint',I,[P,S,I]),('fluid_settings_setstr',I,[P,S,S]),('new_fluid_synth',P,[P]),('fluid_synth_sfload',I,[P,S,I]),('new_fluid_player',P,[P]),('fluid_player_add_mem',I,[P,P,c.c_size_t]),('fluid_player_play',I,[P]),('fluid_player_get_status',I,[P]),('fluid_synth_write_s16',I,[P,I,P,I,I,P,I,I]),('delete_fluid_player',None,[P]),('delete_fluid_synth',None,[P]),('delete_fluid_settings',None,[P])]:
 f=getattr(lib,name);f.restype=ret;f.argtypes=args

def render(entry):
 name,data=entry
 if not name.startswith('MID_'):return
 target=out/(name+'.ogg')
 if target.exists():return name
 settings=lib.new_fluid_settings();lib.fluid_settings_setnum(settings,b'synth.sample-rate',22050.0);lib.fluid_settings_setnum(settings,b'synth.gain',0.6);lib.fluid_settings_setint(settings,b'synth.cpu-cores',1);lib.fluid_settings_setstr(settings,b'player.timing-source',b'sample')
 synth=lib.new_fluid_synth(settings);lib.fluid_synth_sfload(synth,b'/usr/share/sounds/sf2/TimGM6mb.sf2',1);player=lib.new_fluid_player(synth);blob=c.create_string_buffer(data);lib.fluid_player_add_mem(player,blob,len(data));lib.fluid_player_play(player)
 proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','s16le','-ar','22050','-ac','2','-i','pipe:0','-c:a','libvorbis','-q:a','3',str(target)],stdin=subprocess.PIPE)
 buf=(c.c_int16*(4096*2))();frames=0
 while lib.fluid_player_get_status(player)==1 and frames<22050*600:
  lib.fluid_synth_write_s16(synth,4096,buf,0,2,buf,1,2);proc.stdin.write(bytes(buf));frames+=4096
 proc.stdin.close();proc.wait();lib.delete_fluid_player(player);lib.delete_fluid_synth(synth);lib.delete_fluid_settings(settings)
 print(name,round(frames/22050,2),target.stat().st_size,flush=True);return name
with ThreadPoolExecutor(max_workers=3)as pool:list(pool.map(render,entries))
# A fingerprint identifies a requested RIFF-MIDS buffer without shipping decoded score files.
manifest=[]
for name,data in entries:
 if not name.startswith('MDS_') or len(data)<100:continue
 suffix=name[4:];suffix='INTRO' if suffix in ('LOSE','WIN') else suffix
 target='MID_'+suffix+'.ogg'
 h=2166136261
 for v in data[:512]:h=((h^v)*16777619)&0xffffffff
 manifest.append({'name':name,'length':len(data),'hash':h,'file':target})
(out/'manifest.json').write_text(json.dumps(manifest,indent=2))
