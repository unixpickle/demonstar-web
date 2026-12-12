// Web Audio lifecycle model: retain connected nodes just as an audio graph does.
export class AudioHarness {
 connected=new Set(); sources=new Set(); buffersCreated=0; nodesCreated=0; plays=0;
 destination={};
 createBuffer(channels,frames,rate){this.buffersCreated++;const data=Array.from({length:channels},()=>new Float32Array(frames));return {duration:frames/rate,getChannelData:c=>data[c]};}
 makeNode(){const node={connect:target=>{this.connected.add(node);return target},disconnect:()=>this.connected.delete(node)};this.nodesCreated++;return node;}
 createGain(){return Object.assign(this.makeNode(),{gain:{value:1}})}
 createStereoPanner(){return Object.assign(this.makeNode(),{pan:{value:0}})}
 createBufferSource(){const n=Object.assign(this.makeNode(),{buffer:null,loop:false,playbackRate:{value:1},onended:null,endAt:Infinity,start:(_when=0,offset=0)=>{this.plays++;n.endAt=n.loop?Infinity:performance.now()+1000*(n.buffer.duration-offset)/n.playbackRate.value;this.sources.add(n)},stop:()=>{this.sources.delete(n)}});return n;}
 advance(now=performance.now()){for(const n of this.sources)if(n.endAt<=now){this.sources.delete(n);n.onended?.();}}
 stats(){return {connected:this.connected.size,playing:this.sources.size,buffers:this.buffersCreated,nodes:this.nodesCreated,plays:this.plays}}
}
