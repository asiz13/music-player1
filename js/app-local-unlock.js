/* Local encrypted music import.
 * Algorithms are adapted from music-geshizhuanhuan (MIT); see
 * THIRD_PARTY_NOTICES.md. Files are processed only on the user's device. */
const LOCAL_QMC_V1_KEY=Uint8Array.from([
  0xC3,0x4A,0xD6,0xCA,0x90,0x67,0xF7,0x52,0xD8,0xA1,0x66,0x62,0x9F,0x5B,0x09,0x00,
  0xC3,0x5E,0x95,0x23,0x9F,0x13,0x11,0x7E,0xD8,0x92,0x3F,0xBC,0x90,0xBB,0x74,0x0E,
  0xC3,0x47,0x74,0x3D,0x90,0xAA,0x3F,0x51,0xD8,0xF4,0x11,0x84,0x9F,0xDE,0x95,0x1D,
  0xC3,0xC6,0x09,0xD5,0x9F,0xFA,0x66,0xF9,0xD8,0xF0,0xF7,0xA0,0x90,0xA1,0xD6,0xF3,
  0xC3,0xF3,0xD6,0xA1,0x90,0xA0,0xF7,0xF0,0xD8,0xF9,0x66,0xFA,0x9F,0xD5,0x09,0xC6,
  0xC3,0x1D,0x95,0xDE,0x9F,0x84,0x11,0xF4,0xD8,0x51,0x3F,0xAA,0x90,0x3D,0x74,0x47,
  0xC3,0x0E,0x74,0xBB,0x90,0xBC,0x3F,0x92,0xD8,0x7E,0x11,0x13,0x9F,0x23,0x95,0x5E,
  0xC3,0x00,0x09,0x5B,0x9F,0x62,0x66,0xA1,0xD8,0x52,0xF7,0x67,0x90,0xCA,0xD6,0x4A
]);
const LOCAL_QMC_V1_EXTS=new Set([
  'tkm','bkcmp3','bkcm4a','bkcflac','bkcwav','bkcape','bkcogg','bkcwma',
  '666c6163','6d7033','6f6767','6d3461','776176'
]);
const LOCAL_QMC_V2_EXTS=new Set([
  'mflac','mflac0','mgg','mgg0','mgg1','mggl','mmp4','qmcflac','qmcogg',
  'qmc0','qmc2','qmc3','qmc4','qmc6','qmc8'
]);
const LOCAL_KGM_MAGIC=Uint8Array.from([
  0x7C,0xD5,0x32,0xEB,0x86,0x02,0x7F,0x4B,0xA8,0xAF,0xA6,0x8E,0x0F,0xFF,0x99,0x14
]);
const LOCAL_VPR_MAGIC=Uint8Array.from([
  0x05,0x28,0xBC,0x96,0xE9,0xE4,0x5A,0x43,0x91,0xAA,0xBD,0xD0,0x7A,0xF5,0x36,0x31
]);
const LOCAL_KGM_HEADER_LENGTH=1024;
const LOCAL_KGM_MEND_TABLE=Uint8Array.from([
  0xB8,0xD5,0x3D,0xB2,0xE9,0xAF,0x78,0x8C,0x83,0x33,0x71,0x51,0x76,0xA0,0xCD,0x37,
  0x2F,0x3E,0x35,0x8D,0xA9,0xBE,0x98,0xB7,0xE7,0x8C,0x22,0xCE,0x5A,0x61,0xDF,0x68,
  0x69,0x89,0xFE,0xA5,0xB6,0xDE,0xA9,0x77,0xFC,0xC8,0xBD,0xBD,0xE5,0x6D,0x3E,0x5A,
  0x36,0xEF,0x69,0x4E,0xBE,0xE1,0xE9,0x66,0x1C,0xF3,0xD9,0x02,0xB6,0xF2,0x12,0x9B,
  0x44,0xD0,0x6F,0xB9,0x35,0x89,0xB6,0x46,0x6D,0x73,0x82,0x06,0x69,0xC1,0xED,0xD7,
  0x85,0xC2,0x30,0xDF,0xA2,0x62,0xBE,0x79,0x2D,0x62,0x62,0x3D,0x0D,0x7E,0xBE,0x48,
  0x89,0x23,0x02,0xA0,0xE4,0xD5,0x75,0x51,0x32,0x02,0x53,0xFD,0x16,0x3A,0x21,0x3B,
  0x16,0x0F,0xC3,0xB2,0xBB,0xB3,0xE2,0xBA,0x3A,0x3D,0x13,0xEC,0xF6,0x01,0x45,0x84,
  0xA5,0x70,0x0F,0x93,0x49,0x0C,0x64,0xCD,0x31,0xD5,0xCC,0x4C,0x07,0x01,0x9E,0x00,
  0x1A,0x23,0x90,0xBF,0x88,0x1E,0x3B,0xAB,0xA6,0x3E,0xC4,0x73,0x47,0x10,0x7E,0x3B,
  0x5E,0xBC,0xE3,0x00,0x84,0xFF,0x09,0xD4,0xE0,0x89,0x0F,0x5B,0x58,0x70,0x4F,0xFB,
  0x65,0xD8,0x5C,0x53,0x1B,0xD3,0xC8,0xC6,0xBF,0xEF,0x98,0xB0,0x50,0x4F,0x0F,0xEA,
  0xE5,0x83,0x58,0x8C,0x28,0x2C,0x84,0x67,0xCD,0xD0,0x9E,0x47,0xDB,0x27,0x50,0xCA,
  0xF4,0x63,0x63,0xE8,0x97,0x7F,0x1B,0x4B,0x0C,0xC2,0xC1,0x21,0x4C,0xCC,0x58,0xF5,
  0x94,0x52,0xA3,0xF3,0xD3,0xE0,0x68,0xF4,0x00,0x23,0xF3,0x5E,0x0A,0x7B,0x93,0xDD,
  0xAB,0x12,0xB2,0x13,0xE8,0x84,0xD7,0xA7,0x9F,0x0F,0x32,0x4C,0x55,0x1D,0x04,0x36,
  0x52,0xDC,0x03,0xF3,0xF9,0x4E,0x42,0xE9,0x3D,0x61,0xEF,0x7C,0xB6,0xB3,0x93,0x50
]);
const LOCAL_KGM_EXTS=new Set(['kgm','kgma','vpr']);
const LOCAL_ENCRYPTED_EXTS=new Set([
  ...LOCAL_QMC_V1_EXTS,...LOCAL_QMC_V2_EXTS,'ncm','kwm','kgm','kgma','vpr','kgg'
]);

function localFileExtension(name){
  const lower=String(name||'').toLowerCase();
  if(/\.(?:kgma|kgm|vpr)\.(?:flac|mp3|m4a|wav|ogg|ape|aiff|aac)$/.test(lower)){
    return lower.match(/\.(kgma|kgm|vpr)\./)[1];
  }
  return lower.match(/\.([^.]+)$/)?.[1]||'';
}

function isEncryptedLocalMusicName(name){
  return LOCAL_ENCRYPTED_EXTS.has(localFileExtension(name));
}

function isSupportedLocalAudioName(name,type=''){
  return String(type||'').startsWith('audio/')||isEncryptedLocalMusicName(name)||
    /\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|aiff)$/i.test(String(name||''));
}

function localUnlockError(message,code='LOCAL_UNLOCK_ERROR'){
  const error=new Error(message);
  error.code=code;
  return error;
}

function bytesStartWith(bytes,prefix){
  if(bytes.length<prefix.length)return false;
  for(let index=0;index<prefix.length;index++){
    if(bytes[index]!==prefix[index])return false;
  }
  return true;
}

function readU32LE(bytes,offset){
  return ((bytes[offset]||0)|((bytes[offset+1]||0)<<8)|((bytes[offset+2]||0)<<16)|((bytes[offset+3]||0)<<24))>>>0;
}

function readU32BE(bytes,offset){
  return (((bytes[offset]||0)<<24)|((bytes[offset+1]||0)<<16)|((bytes[offset+2]||0)<<8)|(bytes[offset+3]||0))>>>0;
}

function concatBytes(...parts){
  const length=parts.reduce((total,item)=>total+item.length,0);
  const output=new Uint8Array(length);
  let offset=0;
  for(const part of parts){output.set(part,offset);offset+=part.length;}
  return output;
}

function xorRepeatingKey(bytes,key,phase=0){
  const output=new Uint8Array(bytes.length);
  for(let index=0;index<bytes.length;index++){
    output[index]=bytes[index]^key[(phase+index)%key.length];
  }
  return output;
}

function unpadPkcs7(bytes,blockSize){
  if(!bytes.length)throw localUnlockError('AES 解密结果为空','LOCAL_DECRYPT_FAILED');
  const padding=bytes[bytes.length-1];
  if(padding<1||padding>blockSize||padding>bytes.length){
    throw localUnlockError('AES 填充校验失败','LOCAL_DECRYPT_FAILED');
  }
  for(let index=bytes.length-padding;index<bytes.length;index++){
    if(bytes[index]!==padding)throw localUnlockError('AES 填充校验失败','LOCAL_DECRYPT_FAILED');
  }
  return bytes.slice(0,bytes.length-padding);
}

function bytesToWordArray(bytes){
  const words=[];
  for(let index=0;index<bytes.length;index++){
    words[index>>>2]=(words[index>>>2]||0)|(bytes[index]<<(24-(index%4)*8));
  }
  return CryptoJS.lib.WordArray.create(words,bytes.length);
}

function wordArrayToBytes(wordArray){
  const words=wordArray.words;
  const length=wordArray.sigBytes;
  const bytes=new Uint8Array(length);
  for(let index=0;index<length;index++){
    bytes[index]=(words[index>>>2]>>>(24-(index%4)*8))&0xff;
  }
  return bytes;
}

function aesEcbDecryptNoPadding(bytes,keyText){
  if(typeof CryptoJS==='undefined')throw localUnlockError('缺少 AES 解密组件','LOCAL_CRYPTO_UNAVAILABLE');
  const key=CryptoJS.enc.Utf8.parse(keyText);
  const decrypted=CryptoJS.AES.decrypt(
    {ciphertext:bytesToWordArray(bytes)},
    key,
    {mode:CryptoJS.mode.ECB,padding:CryptoJS.pad.NoPadding}
  );
  return wordArrayToBytes(decrypted);
}

function base64ToBytes(value){
  const binary=atob(String(value||''));
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
  return bytes;
}

function bytesToLatin1(bytes){
  let text='';
  for(let index=0;index<bytes.length;index+=8192){
    text+=String.fromCharCode(...bytes.subarray(index,Math.min(bytes.length,index+8192)));
  }
  return text;
}

function textBytes(value){
  return Uint8Array.from(String(value||''),character=>character.charCodeAt(0)&0xff);
}

function isBase64Bytes(bytes){
  if(!bytes.length)return false;
  for(const value of bytes){
    const valid=(value>=65&&value<=90)||(value>=97&&value<=122)||(value>=48&&value<=57)||
      value===43||value===47||value===61;
    if(!valid)return false;
  }
  return true;
}

function stripLeadingZeros(bytes){
  let offset=0;
  while(offset<bytes.length&&bytes[offset]===0)offset++;
  return bytes.subarray(offset);
}

function sniffLocalAudioContainer(bytes){
  const data=stripLeadingZeros(bytes);
  if(data.length<4)return 'bin';
  const text=String.fromCharCode(...data.subarray(0,16));
  if(text.startsWith('fLaC'))return 'flac';
  if(text.startsWith('OggS'))return 'ogg';
  if(text.startsWith('ID3'))return 'mp3';
  if(text.startsWith('RIFF')&&String.fromCharCode(...data.subarray(8,12))==='WAVE')return 'wav';
  if(text.slice(4,8)==='ftyp')return 'm4a';
  if(text.startsWith('MAC '))return 'ape';
  if(text.startsWith('wvpk'))return 'wv';
  if(text.startsWith('FORM')&&/AIFF|AIFC/.test(text.slice(8,12)))return 'aiff';
  if(data[0]===0xff&&(data[1]&0xe0)===0xe0)return 'mp3';
  return 'bin';
}

function localAudioMime(container){
  return {
    mp3:'audio/mpeg',flac:'audio/flac',ogg:'audio/ogg',wav:'audio/wav',m4a:'audio/mp4',
    ape:'audio/ape',wv:'audio/wavpack',aiff:'audio/aiff',bin:'application/octet-stream'
  }[container]||'application/octet-stream';
}

function sniffImageMime(bytes){
  if(bytesStartWith(bytes,Uint8Array.from([0x89,0x50,0x4e,0x47])))return 'image/png';
  if(bytesStartWith(bytes,Uint8Array.from([0xff,0xd8,0xff])))return 'image/jpeg';
  if(bytesStartWith(bytes,Uint8Array.from([0x47,0x49,0x46])))return 'image/gif';
  if(bytesStartWith(bytes,Uint8Array.from([0x52,0x49,0x46,0x46])))return 'image/webp';
  return 'application/octet-stream';
}

function createDecodedLocalFile(result){
  const extension=result.container==='bin'?(result.extension||'mp3'):result.container;
  const base=String(result.originalName||result.title||'local-audio')
    .replace(/(?:\.(?:kgma|kgm|vpr))?\.[^.]+$/i,'');
  const safeBase=base.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim()||'local-audio';
  const fileName=`${safeBase}.${extension}`;
  const mime=localAudioMime(result.container);
  const blob=new Blob([result.bytes],{type:mime});
  const file=typeof File==='function'
    ?new File([blob],fileName,{type:mime,lastModified:Date.now()})
    :blob;
  return {
    bytes:result.bytes,blob,file,fileName,container:result.container,
    source:result.source||'encrypted',encryptedFormat:result.encryptedFormat||'加密格式',
    title:result.title||'',artist:result.artist||'',album:result.album||'',
    coverBlob:result.cover&&result.cover.length?new Blob([result.cover],{type:sniffImageMime(result.cover)}):null
  };
}

function decodeNcmFile(bytes,fileName){
  const magic=Uint8Array.from([0x43,0x54,0x45,0x4e,0x46,0x44,0x41,0x4d]);
  if(bytes.length<0x2c||!bytesStartWith(bytes,magic)){
    throw localUnlockError(`${fileName}: 不是合法的 NCM 文件`,'LOCAL_NCM_INVALID');
  }
  let offset=10;
  const keyLength=readU32LE(bytes,offset);offset+=4;
  if(!keyLength||offset+keyLength>bytes.length)throw localUnlockError(`${fileName}: NCM 密钥区损坏`,'LOCAL_NCM_INVALID');
  const keyBlob=bytes.slice(offset,offset+keyLength).map(value=>value^0x64);
  offset+=keyLength;
  const keyPlain=unpadPkcs7(aesEcbDecryptNoPadding(keyBlob,'hzHRAmso5kInbaxW'),16);
  const rc4Key=keyPlain.slice(17);

  const metaLength=readU32LE(bytes,offset);offset+=4;
  let metadata={};
  if(metaLength){
    if(offset+metaLength>bytes.length)throw localUnlockError(`${fileName}: NCM 元数据区损坏`,'LOCAL_NCM_INVALID');
    const metaXor=bytes.slice(offset,offset+metaLength).map(value=>value^0x63);
    offset+=metaLength;
    const prefix=textBytes("163 key(Don't modify):");
    if(bytesStartWith(metaXor,prefix)){
      try{
        const decoded=atob(bytesToLatin1(metaXor.subarray(prefix.length)));
        const payload=Uint8Array.from(decoded,character=>character.charCodeAt(0));
        const plain=unpadPkcs7(aesEcbDecryptNoPadding(payload,"#14ljk_!\\]&0U<'("),16);
        metadata=JSON.parse(new TextDecoder().decode(plain.subarray(6)));
      }catch(error){
        if(error?.code)throw error;
        metadata={};
      }
    }
  }
  offset+=5;
  let cover=null;
  if(offset+8<=bytes.length){
    const imageSpace=readU32LE(bytes,offset);offset+=4;
    const imageSize=readU32LE(bytes,offset);offset+=4;
    if(imageSize&&offset+imageSize<=bytes.length)cover=bytes.slice(offset,offset+imageSize);
    offset+=imageSpace;
    if(offset>bytes.length)offset=bytes.length;
  }
  if(offset>=bytes.length||!rc4Key.length)throw localUnlockError(`${fileName}: NCM 音频区损坏`,'LOCAL_NCM_INVALID');
  const box=new Uint8Array(256);
  const sbox=Uint8Array.from({length:256},(_,index)=>index);
  let j=0;
  for(let index=0;index<256;index++){
    j=(j+sbox[index]+rc4Key[index%rc4Key.length])&0xff;
    const swapped=sbox[index];sbox[index]=sbox[j];sbox[j]=swapped;
  }
  for(let index=0;index<256;index++){
    box[index]=sbox[(sbox[index]+sbox[(index+sbox[index])&0xff])&0xff];
  }
  const encrypted=bytes.subarray(offset);
  const audio=new Uint8Array(encrypted.length);
  for(let index=0;index<encrypted.length;index++)audio[index]=encrypted[index]^box[(index+1)&0xff];
  const container=String(metadata.format||sniffLocalAudioContainer(audio)).toLowerCase();
  const artists=Array.isArray(metadata.artist)?metadata.artist:[];
  const firstArtist=Array.isArray(artists[0])?artists[0][0]:artists[0];
  return createDecodedLocalFile({
    bytes:audio,container,cover,source:'ncm',encryptedFormat:'网易云 NCM',originalName:fileName,
    title:metadata.musicName||'',artist:firstArtist||'',album:metadata.album||''
  });
}

function qmc1Transform(bytes,key,offsetStart=0){
  const output=new Uint8Array(bytes);
  const boundary=0x7fff;
  let position=offsetStart;
  let index=0;
  while(index<output.length){
    const phase=position<=boundary?position%128:(position%boundary)%128;
    const remaining=position<=boundary?boundary+1-position:boundary-(position%boundary);
    const take=Math.min(remaining,output.length-index);
    for(let column=0;column<take;column++){
      output[index+column]^=key[(phase+column)%key.length];
    }
    index+=take;
    position+=take;
  }
  return output;
}

function teaMix(value,sum,key1,key2){
  const left=(((value<<4)>>>0)+key1)>>>0;
  const right=((value>>>5)+key2)>>>0;
  const middle=(sum+value)>>>0;
  return (left^middle^right)>>>0;
}

function teaDecryptBlock(high,low,keyWords){
  let left=high>>>0;
  let right=low>>>0;
  let sum=Math.imul(0x9e3779b9,16)>>>0;
  for(let round=0;round<16;round++){
    right=(right-teaMix(left,sum,keyWords[2],keyWords[3]))>>>0;
    left=(left-teaMix(right,sum,keyWords[0],keyWords[1]))>>>0;
    sum=(sum-0x9e3779b9)>>>0;
  }
  return {high:left,low:right};
}

function teaCbcDecrypt(ciphertext,keyBytes){
  if(ciphertext.length%8!==0||ciphertext.length<10){
    throw localUnlockError('QMC TEA 密文长度非法','LOCAL_QMC_KEY_INVALID');
  }
  const keyWords=[
    readU32BE(keyBytes,0),readU32BE(keyBytes,4),readU32BE(keyBytes,8),readU32BE(keyBytes,12)
  ];
  const plain=new Uint8Array(ciphertext.length);
  let previousHigh=0,previousLow=0,currentHigh=0,currentLow=0;
  for(let offset=0;offset<ciphertext.length;offset+=8){
    const blockHigh=readU32BE(ciphertext,offset);
    const blockLow=readU32BE(ciphertext,offset+4);
    const decrypted=teaDecryptBlock(blockHigh^currentHigh,blockLow^currentLow,keyWords);
    const plainHigh=(decrypted.high^previousHigh)>>>0;
    const plainLow=(decrypted.low^previousLow)>>>0;
    plain[offset]=(plainHigh>>>24)&0xff;plain[offset+1]=(plainHigh>>>16)&0xff;
    plain[offset+2]=(plainHigh>>>8)&0xff;plain[offset+3]=plainHigh&0xff;
    plain[offset+4]=(plainLow>>>24)&0xff;plain[offset+5]=(plainLow>>>16)&0xff;
    plain[offset+6]=(plainLow>>>8)&0xff;plain[offset+7]=plainLow&0xff;
    previousHigh=blockHigh;previousLow=blockLow;
    currentHigh=decrypted.high;currentLow=decrypted.low;
  }
  const padding=plain[0]&7;
  const start=1+padding+2;
  const end=plain.length-7;
  if(start>end)throw localUnlockError('QMC TEA 明文长度非法','LOCAL_QMC_KEY_INVALID');
  for(let index=end;index<plain.length;index++){
    if(plain[index]!==0)throw localUnlockError('QMC TEA 尾部校验失败','LOCAL_QMC_KEY_INVALID');
  }
  return plain.slice(start,end);
}

function simpleQmcKey8(){
  const output=new Uint8Array(8);
  for(let index=0;index<8;index++){
    const value=Math.abs(Math.tan(Math.fround(106+Math.fround(Math.fround(index*Math.fround(0.1))))));
    output[index]=Math.max(0,Math.min(Math.trunc(Math.fround(Math.fround(value)*100)),255));
  }
  return output;
}

function deriveQmcMasterKey(ekeyBytes){
  // EKey v2 strings carry base64("QQMusic EncV2,Key:") before the base64 payload.
  const v2Prefix=textBytes('UVFNdXNpYyBFbmNWMixLZXk6');
  if(bytesStartWith(ekeyBytes,v2Prefix)){
    let payload=base64ToBytes(bytesToLatin1(ekeyBytes.subarray(v2Prefix.length)));
    payload=teaCbcDecrypt(payload,Uint8Array.from([
      0x33,0x38,0x36,0x5A,0x4A,0x59,0x21,0x40,0x23,0x2A,0x24,0x25,0x5E,0x26,0x29,0x28
    ]));
    payload=teaCbcDecrypt(payload,Uint8Array.from([
      0x2A,0x2A,0x23,0x21,0x28,0x23,0x24,0x25,0x26,0x5E,0x61,0x31,0x63,0x5A,0x2C,0x54
    ]));
    const zero=payload.indexOf(0);
    return deriveQmcMasterKeyV1(zero>=0?payload.slice(0,zero):payload);
  }
  return deriveQmcMasterKeyV1(ekeyBytes);
}

function deriveQmcMasterKeyV1(ekeyBytes){
  const decoded=base64ToBytes(bytesToLatin1(ekeyBytes));
  if(decoded.length<8)throw localUnlockError('QMC EKey 长度不足','LOCAL_QMC_KEY_INVALID');
  const header=decoded.slice(0,8);
  const simple=simpleQmcKey8();
  const teaKey=new Uint8Array(16);
  for(let index=0;index<8;index++){
    teaKey[index*2]=simple[index];
    teaKey[index*2+1]=header[index];
  }
  return concatBytes(header,teaCbcDecrypt(decoded.slice(8),teaKey));
}

function parseQmcFooter(tail){
  if(tail.length<8)return null;
  const endsWith=marker=>{
    if(tail.length<marker.length)return false;
    for(let index=0;index<marker.length;index++){
      if(tail[tail.length-marker.length+index]!==marker[index])return false;
    }
    return true;
  };
  if(endsWith(Uint8Array.from([0x53,0x54,0x61,0x67]))){
    const body=tail.subarray(0,tail.length-4);
    const length=readU32BE(body,body.length-4);
    const payload=body.subarray(Math.max(0,body.length-4-length),body.length-4);
    const parts=new TextDecoder().decode(payload).split(',');
    if(parts.length!==3||parts[1]!=='2')throw localUnlockError('QMC STag 内容非法','LOCAL_QMC_INVALID');
    return {size:length+8,ekey:null,kind:'STag'};
  }
  if(endsWith(Uint8Array.from([0x51,0x54,0x61,0x67]))){
    const body=tail.subarray(0,tail.length-4);
    const length=readU32BE(body,body.length-4);
    const payload=body.subarray(Math.max(0,body.length-4-length),body.length-4);
    const parts=new TextDecoder().decode(payload).split(',');
    if(parts.length!==3||parts[2]!=='2'||!isBase64Bytes(Uint8Array.from(parts[0],character=>character.charCodeAt(0)))){
      throw localUnlockError('QMC QTag 内容非法','LOCAL_QMC_INVALID');
    }
    return {size:length+8,ekey:parts[0],kind:'QTag'};
  }
  if(endsWith(Uint8Array.from([0x6d,0x75,0x73,0x69,0x63,0x65,0x78,0x00]))){
    return {size:204,ekey:null,kind:'MusicEx'};
  }
  const length=readU32LE(tail,tail.length-4);
  if(length>0x500||tail.length<length+4)return null;
  const ekeyBytes=tail.subarray(tail.length-4-length,tail.length-4);
  const zero=ekeyBytes.indexOf(0);
  const value=ekeyBytes.subarray(0,zero>=0?zero:ekeyBytes.length);
  if(!isBase64Bytes(value))return null;
  return {size:length+4,ekey:bytesToLatin1(value),kind:'PcV1Legacy'};
}

function compressQmcMapKey(longKey){
  if(!longKey.length)throw localUnlockError('QMC Map 密钥为空','LOCAL_QMC_KEY_INVALID');
  const output=new Uint8Array(128);
  for(let index=0;index<128;index++){
    const source=(index*index+71214)%longKey.length;
    const shift=(source+4)%8;
    // Matches the reference/unlock-music key_compress: both shifts use the same
    // `shift` value (it is not a full byte rotation).
    output[index]=((longKey[source]<<shift)|(longKey[source]>>shift))&0xff;
  }
  return output;
}

function qmc2Hash(key){
  let hash=1;
  for(const value of key){
    if(value===0)continue;
    const next=Math.imul(hash,value)>>>0;
    if(next===0||next<=hash)break;
    hash=next;
  }
  return hash;
}

function qmcSegmentKey(segment,seed,hash){
  if(!seed)return 0;
  const denominator=(segment+1)*seed;
  return Math.trunc(hash/denominator*100);
}

function decryptQmcRc4(bytes,masterKey){
  const key=masterKey;
  const size=key.length;
  const state=Uint16Array.from({length:size},(_,index)=>index&0xff);
  let j=0;
  for(let index=0;index<size;index++){
    j=(j+state[index]+key[index%size])%size;
    const swapped=state[index];state[index]=state[j];state[j]=swapped;
  }
  let first=0,second=0;
  const nextByte=()=>{
    first=(first+1)%size;
    second=(second+state[first])%size;
    const swapped=state[first];state[first]=state[second];state[second]=swapped;
    return state[(state[first]+state[second])%size];
  };
  const hash=qmc2Hash(key);
  const keyStream=new Uint8Array(0x1400+512);
  for(let index=0;index<keyStream.length;index++)keyStream[index]=nextByte();
  const output=new Uint8Array(bytes.length);
  const firstSegment=0x80,segmentSize=0x1400;
  let position=0,start=0;
  if(position<firstSegment){
    const take=Math.min(firstSegment,bytes.length);
    for(let index=0;index<take;index++){
      const current=position+index;
      output[index]=bytes[index]^key[qmcSegmentKey(current,key[current%size],hash)%size];
    }
    start+=take;position+=take;
  }
  while(start<bytes.length){
    const segment=Math.floor(position/segmentSize);
    const blockOffset=position%segmentSize;
    const seed=key[segment%size];
    const skip=qmcSegmentKey(segment,seed,hash)&0x1ff;
    const take=Math.min(segmentSize-blockOffset,bytes.length-start);
    for(let index=0;index<take;index++){
      output[start+index]=bytes[start+index]^keyStream[skip+blockOffset+index];
    }
    start+=take;position+=take;
  }
  return output;
}

function normalizeLocalQmcEkey(value){
  let text=String(value||'').replace(/\s+/g,'').trim();
  if(/^ekey[:=]/i.test(text))text=text.slice(5);
  if((text.startsWith('"')&&text.endsWith('"'))||(text.startsWith("'")&&text.endsWith("'"))){
    text=text.slice(1,-1);
  }
  return text;
}

function isUsableLocalQmcEkey(value){
  const text=normalizeLocalQmcEkey(value);
  if(text.length<12)return false;
  return isBase64Bytes(Uint8Array.from(text,character=>character.charCodeAt(0)));
}

function decodeQmcFile(bytes,fileName,extension){
  if(LOCAL_QMC_V1_EXTS.has(extension)){
    const audio=qmc1Transform(bytes,LOCAL_QMC_V1_KEY);
    return createDecodedLocalFile({
      bytes:audio,container:sniffLocalAudioContainer(audio),source:'qmc-v1',
      encryptedFormat:'QQ 音乐 QMC v1',originalName:fileName
    });
  }
  let footer=null;
  try{footer=parseQmcFooter(bytes.subarray(Math.max(0,bytes.length-1024)));}catch(error){footer=null;}
  if(!footer){
    const head=qmc1Transform(bytes.slice(0,64),LOCAL_QMC_V1_KEY);
    if(sniffLocalAudioContainer(head)!=='bin'){
      const audio=qmc1Transform(bytes,LOCAL_QMC_V1_KEY);
      return createDecodedLocalFile({
        bytes:audio,container:sniffLocalAudioContainer(audio),source:'qmc-v1',
        encryptedFormat:'QQ 音乐 QMC v1',originalName:fileName
      });
    }
    throw localUnlockError(`${fileName}: 未找到 QMC 内嵌密钥尾包`,'LOCAL_QMC_KEY_MISSING');
  }
  let ekey=footer.ekey||'';
  let ekeySource=ekey?'embedded':'';
  if(!ekey){
    const manual=normalizeLocalQmcEkey(appSettings?.qmcEkey||'');
    if(manual){
      if(!isUsableLocalQmcEkey(manual)){
        throw localUnlockError(
          `${fileName}: 设置中的 QQ 音乐 EKey 不是有效的 Base64 字符串，请在“设置 → 播放与存储 → QQ 音乐 EKey（可选）”中检查后重试。`,
          'LOCAL_QMC_KEY_INVALID'
        );
      }
      ekey=manual;
      ekeySource='manual';
    }
  }
  if(!ekey){
    const hint=footer.kind==='STag'
      ?'安卓 STag 文件不含 EKey'
      :footer.kind==='MusicEx'
        ?'新版 MusicEx 文件不含 EKey'
        :'该 QMC 文件不含 EKey';
    throw localUnlockError(
      `${fileName}: ${hint}，需要对应账号的 EKey。请在“设置 → 播放与存储 → QQ 音乐 EKey（可选）”中粘贴 EKey 后重试；当前版本不会读取或绕过本地密钥库。`,
      'LOCAL_QMC_KEY_MISSING'
    );
  }
  let masterKey;
  try{
    masterKey=deriveQmcMasterKey(Uint8Array.from(ekey,character=>character.charCodeAt(0)));
  }catch(error){
    throw localUnlockError(
      `${fileName}: ${ekeySource==='manual'?'设置中的 QQ 音乐 EKey':'文件内嵌 EKey'}解析失败，请确认 EKey 来自对应 QQ 音乐账号且未过期（${error?.message||'密钥无效'}）。`,
      'LOCAL_QMC_KEY_INVALID'
    );
  }
  const encrypted=bytes.subarray(0,bytes.length-footer.size);
  const audio=masterKey.length<=300
    ?qmc1Transform(encrypted,compressQmcMapKey(masterKey))
    :decryptQmcRc4(encrypted,masterKey);
  return createDecodedLocalFile({
    bytes:audio,container:sniffLocalAudioContainer(audio),source:`qmc-v2:${footer.kind}`,
    encryptedFormat:`QQ 音乐 QMC v2 ${footer.kind}${ekeySource==='manual'?'（手动 EKey）':''}`,
    originalName:fileName
  });
}

function decodeKwmFile(bytes,fileName){
  const headerLength=1024,keyLength=32;
  if(bytes.length<headerLength+keyLength*2)throw localUnlockError(`${fileName}: KWM 文件过短`,'LOCAL_KWM_INVALID');
  const body=bytes.subarray(headerLength);
  const candidates=[];
  let previous=body.slice(0,keyLength);
  const scanChunks=Math.min(2048,Math.floor(body.length/keyLength));
  for(let index=1;index<scanChunks;index++){
    const chunk=body.subarray(index*keyLength,(index+1)*keyLength);
    if(chunk.length===previous.length&&chunk.every((value,offset)=>value===previous[offset]))candidates.push(chunk);
    previous=chunk;
  }
  if(previous.length===keyLength)candidates.push(concatBytes(previous.subarray(16),previous.subarray(0,16)));
  const probeKey=key=>sniffLocalAudioContainer(xorRepeatingKey(body.subarray(0,4096),key))!=='bin';
  let chosen=candidates.find(probeKey)||null;
  if(!chosen){
    for(let index=0;index<Math.min(64,Math.floor(body.length/keyLength));index++){
      const candidate=body.subarray(index*keyLength,(index+1)*keyLength);
      if(probeKey(candidate)){chosen=candidate;break;}
    }
  }
  if(!chosen)chosen=candidates[0]||body.subarray(0,keyLength);
  const audio=xorRepeatingKey(body,chosen);
  return createDecodedLocalFile({
    bytes:audio,container:sniffLocalAudioContainer(audio),source:'kwm',
    encryptedFormat:'酷我音乐 KWM',originalName:fileName
  });
}

let localKugouPublicKeyPromise=null;

function loadLocalKugouPublicKey(){
  if(localKugouPublicKeyPromise)return localKugouPublicKeyPromise;
  const promise=(async()=>{
    const xz=globalThis['xz-decompress'];
    if(!xz||typeof xz.XzReadableStream!=='function'){
      throw localUnlockError(
        '缺少 XZ 解压组件（vendor/xz-decompress.js），无法加载酷狗解密公钥。',
        'LOCAL_KGM_KEY_UNAVAILABLE'
      );
    }
    let response;
    try{
      response=await fetch('./vendor/kugou_key.xz',{cache:'force-cache'});
    }catch(error){
      throw localUnlockError(
        '无法读取酷狗解密公钥（vendor/kugou_key.xz），请确认应用安装完整。',
        'LOCAL_KGM_KEY_UNAVAILABLE'
      );
    }
    if(!response||!response.ok){
      throw localUnlockError(
        `酷狗解密公钥读取失败（HTTP ${response?.status||'未知'}），请确认应用安装完整。`,
        'LOCAL_KGM_KEY_UNAVAILABLE'
      );
    }
    let compressedStream=response.body;
    if(!compressedStream){
      compressedStream=new Blob([await response.arrayBuffer()]).stream();
    }
    let decompressed;
    try{
      decompressed=await new Response(new xz.XzReadableStream(compressedStream)).arrayBuffer();
    }catch(error){
      throw localUnlockError('酷狗解密公钥解压失败，请确认应用安装完整。','LOCAL_KGM_KEY_UNAVAILABLE');
    }
    const publicKey=new Uint8Array(decompressed);
    if(publicKey.length<LOCAL_KGM_HEADER_LENGTH){
      throw localUnlockError('酷狗解密公钥内容异常（长度不足）。','LOCAL_KGM_KEY_UNAVAILABLE');
    }
    return publicKey;
  })();
  localKugouPublicKeyPromise=promise;
  promise.catch(()=>{
    if(localKugouPublicKeyPromise===promise)localKugouPublicKeyPromise=null;
  });
  return promise;
}

function kgmScramble(value){
  return (value^((value&0x0f)<<4))&0xff;
}

function decryptKgmAudio(audio,publicKey,cryptoTest,fileName){
  const mend=LOCAL_KGM_MEND_TABLE;
  const phaseColumns=Array.from({length:17},(_,phase)=>Array.from({length:16},(_,column)=>{
    const ownIndex=(phase*16+column)%17;
    return {
      ownValue:ownIndex<16?cryptoTest[ownIndex]:0,
      publicIndex:(phase*16+column)%mend.length
    };
  }));
  const output=new Uint8Array(audio.length);
  for(let blockIndex=0;blockIndex*16<audio.length;blockIndex++){
    if(blockIndex>=publicKey.length){
      throw localUnlockError(`${fileName}: 酷狗公钥长度不足（文件过大或损坏）`,'LOCAL_KGM_INVALID');
    }
    const phase=blockIndex%17;
    const publicValue=publicKey[blockIndex];
    const columns=phaseColumns[phase];
    const start=blockIndex*16;
    const end=Math.min(start+16,audio.length);
    for(let offset=start;offset<end;offset++){
      const column=columns[offset-start];
      const xormask=kgmScramble((publicValue^mend[column.publicIndex])&0xff);
      output[offset]=kgmScramble((audio[offset]^column.ownValue)&0xff)^xormask;
    }
  }
  return output;
}

async function decodeKgmFile(bytes,fileName,extension){
  if(bytes.length<LOCAL_KGM_HEADER_LENGTH+16){
    throw localUnlockError(`${fileName}: KGM/KGMA/VPR 文件过短或损坏`,'LOCAL_KGM_INVALID');
  }
  const isKgm=bytesStartWith(bytes,LOCAL_KGM_MAGIC);
  const isVpr=bytesStartWith(bytes,LOCAL_VPR_MAGIC);
  if(!isKgm&&!isVpr){
    throw localUnlockError(`${fileName}: 不是合法的 KGM/KGMA/VPR 文件`,'LOCAL_KGM_INVALID');
  }
  const cryptoVersion=readU32LE(bytes,0x14);
  if(cryptoVersion===5){
    throw localUnlockError(
      `${fileName}: 酷狗 KGG(v5) 需要客户端密钥库，当前版本暂不支持。`,
      'LOCAL_KGM_UNSUPPORTED'
    );
  }
  const audioOffset=readU32LE(bytes,0x10);
  if(audioOffset<LOCAL_KGM_HEADER_LENGTH||audioOffset>=bytes.length){
    throw localUnlockError(`${fileName}: KGM 头部音频偏移无效`,'LOCAL_KGM_INVALID');
  }
  const publicKey=await loadLocalKugouPublicKey();
  const cryptoTest=bytes.subarray(0x1c,0x2c);
  const audio=decryptKgmAudio(bytes.subarray(audioOffset),publicKey,cryptoTest,fileName);
  if(!audio.length){
    throw localUnlockError(`${fileName}: KGM 音频数据为空`,'LOCAL_KGM_INVALID');
  }
  const container=sniffLocalAudioContainer(audio);
  if(container==='bin'){
    throw localUnlockError(
      `${fileName}: KGM 解密失败，公钥或文件可能已损坏（或使用了暂不支持的加密版本）。`,
      'LOCAL_KGM_INVALID'
    );
  }
  const encryptedFormat=extension==='vpr'
    ?'酷狗音乐 VPR'
    :extension==='kgma'
      ?'酷狗音乐 KGMA'
      :'酷狗音乐 KGM';
  return createDecodedLocalFile({
    bytes:audio,container,source:`kgm-v${cryptoVersion}`,encryptedFormat,originalName:fileName
  });
}

async function decryptLocalEncryptedFile(file){
  const fileName=file?.name||'local-audio';
  const extension=localFileExtension(fileName);
  if(!isEncryptedLocalMusicName(fileName)){
    throw localUnlockError(`${fileName}: 不是受支持的加密音乐文件`,'LOCAL_UNLOCK_UNSUPPORTED');
  }
  if(extension==='kgg'){
    throw localUnlockError(
      `${fileName}: 酷狗 KGG(v5) 需要客户端密钥库，当前版本暂不支持。`,
      'LOCAL_KGM_UNSUPPORTED'
    );
  }
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(extension==='ncm')return decodeNcmFile(bytes,fileName);
  if(extension==='kwm')return decodeKwmFile(bytes,fileName);
  if(LOCAL_KGM_EXTS.has(extension))return await decodeKgmFile(bytes,fileName,extension);
  if(LOCAL_QMC_V1_EXTS.has(extension)||LOCAL_QMC_V2_EXTS.has(extension)){
    return decodeQmcFile(bytes,fileName,extension);
  }
  throw localUnlockError(`${fileName}: 无法识别加密格式`,'LOCAL_UNLOCK_UNSUPPORTED');
}

async function decryptLocalAudioFileIfNeeded(file){
  if(!isEncryptedLocalMusicName(file?.name))return null;
  return await decryptLocalEncryptedFile(file);
}




