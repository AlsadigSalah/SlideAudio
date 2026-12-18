importScripts('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js');
onmessage=({data:{id,pcm,rate}})=>{
  const enc=new lamejs.Mp3Encoder(1,rate,32),parts=[];
  for(let i=0;i<pcm.length;i+=115200)parts.push(enc.encodeBuffer(pcm.subarray(i,i+115200)));
  parts.push(enc.flush());postMessage({id,parts});
};
