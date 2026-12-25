import * as THREE from 'three';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/SkeletonUtils.js';

/*
 * CS:STRIKE — Dust II inspired FPS
 * GLB assets: Touhid-HZ/shooter-asset-library (CC0), Kenney / Quaternius.
 * All remote models have procedural fallbacks so the game remains playable
 * if a CDN or an individual model is unavailable.
 */
const $ = id => document.getElementById(id);
const game=$('game'), menu=$('menu'), hud=$('hud'), pause=$('pause');
const ASSET='https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/';
const MODEL={
  soldier:ASSET+'assets/characters/q-toonshooter-character-soldier.glb',
  enemy:ASSET+'assets/characters/q-toonshooter-character-enemy.glb',
  rifle:ASSET+'assets/weapons/q-guns50-assaultrifle-1.glb',
  crate:ASSET+'assets/props/k-props-crate-a.glb'
};
let scene,camera,renderer,clock,loader,started=false,locked=false,health=100,kills=0,mag=30,reserve=90,reloading=false;
let yaw=0,pitch=0,weapon,flash,raycaster=new THREE.Raycaster(),bots=[],keys={},audioCtx;
let playerVelocity=new THREE.Vector3(),worldSolids=[],zone='T SPAWN',modelCache={},muzzleTimer=0,gameOver=false;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mat=(color,rough=.88,metal=0)=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal});
function sound(kind){
 try{
  audioCtx ||= new AudioContext();if(audioCtx.state==='suspended')audioCtx.resume();
  const t=audioCtx.currentTime,o=audioCtx.createOscillator(),g=audioCtx.createGain(),f=audioCtx.createBiquadFilter();
  o.connect(f);f.connect(g);g.connect(audioCtx.destination);f.type='lowpass';
  f.frequency.value=kind==='shot'?1200:kind==='reload'?2600:3600;
  if(kind==='shot'){o.type='sawtooth';o.frequency.setValueAtTime(155,t);o.frequency.exponentialRampToValueAtTime(36,t+.17);g.gain.setValueAtTime(.22,t);g.gain.exponentialRampToValueAtTime(.001,t+.2);o.start(t);o.stop(t+.21)}
  else if(kind==='reload'){o.type='square';o.frequency.setValueAtTime(330,t);o.frequency.setValueAtTime(190,t+.18);o.frequency.setValueAtTime(470,t+.4);g.gain.setValueAtTime(.07,t);g.gain.exponentialRampToValueAtTime(.001,t+.52);o.start(t);o.stop(t+.53)}
  else{o.type='triangle';o.frequency.setValueAtTime(kind==='hit'?760:460,t);o.frequency.exponentialRampToValueAtTime(170,t+.13);g.gain.setValueAtTime(.08,t);g.gain.exponentialRampToValueAtTime(.001,t+.15);o.start(t);o.stop(t+.16)}
 }catch(e){}
}
function texture(base,noise=28,repeat=1){
 const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');
 x.fillStyle=base;x.fillRect(0,0,512,512);
 for(let i=0;i<11000;i++){const a=Math.random()*noise/255;x.fillStyle=Math.random()>.5?'rgba(255,255,255,'+a+')':'rgba(0,0,0,'+a+')';x.fillRect(Math.random()*512,Math.random()*512,1+Math.random()*4,1+Math.random()*4)}
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat,repeat);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const stone=new THREE.MeshStandardMaterial({map:texture('#c9b99a',30,3),color:0xffffff,roughness:.98});
const paleStone=new THREE.MeshStandardMaterial({map:texture('#ded0b2',24,2),color:0xffffff,roughness:.98});
const sand=new THREE.MeshStandardMaterial({map:texture('#c4ae86',35,8),color:0xffffff,roughness:1});
const darkStone=new THREE.MeshStandardMaterial({map:texture('#827764',32,2),color:0xffffff,roughness:.96});
const wood=new THREE.MeshStandardMaterial({map:texture('#94714b',30,2),color:0xffffff,roughness:.92});
const metal=mat(0x343a3a,.45,.7),blueMetal=mat(0x344e58,.55,.45),redMetal=mat(0x78513a,.55,.35);
function addBox(x,y,z,sx,sy,sz,material,solid=true){
 const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);
 if(solid){m.userData.solid=true;worldSolids.push(new THREE.Box3().setFromObject(m))}
 return m;
}
function addCylinder(x,y,z,r,h,material){
 const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,20),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);return m;
}
function label(text,x,y,z,color='#f0d7a0'){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const c=canvas.getContext('2d');
 c.clearRect(0,0,512,128);c.fillStyle='rgba(18,22,21,.78)';c.fillRect(8,8,496,112);
 c.strokeStyle=color;c.lineWidth=5;c.strokeRect(10,10,492,108);c.font='bold 48px Arial';c.textAlign='center';c.textBaseline='middle';c.fillStyle=color;c.fillText(text,256,65);
 const tex=new THREE.CanvasTexture(canvas);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(4.2,1.05),new THREE.MeshBasicMaterial({map:tex,transparent:true,side:THREE.DoubleSide,depthWrite:false}));
 mesh.position.set(x,y,z);scene.add(mesh);return mesh;
}
function addWall(x,z,w,d,h=5,material=stone){
 return addBox(x,h/2,z,w,h,d,material,true);
}
function addArch(x,z,orientation='z'){
 const g=new THREE.Group(),m=stone;
 const left=new THREE.Mesh(new THREE.BoxGeometry(.7,4.1,1),m),right=left.clone(),top=new THREE.Mesh(new THREE.BoxGeometry(4.5,.65,1),paleStone);
 left.position.set(-1.9,2,0);right.position.set(1.9,2,0);top.position.set(0,4.05,0);g.add(left,right,top);
 if(orientation==='x')g.rotation.y=Math.PI/2;g.position.set(x,0,z);scene.add(g);
 worldSolids.push(new THREE.Box3().setFromObject(left).translate(g.position),new THREE.Box3().setFromObject(right).translate(g.position),new THREE.Box3().setFromObject(top).translate(g.position));
}
function createDustII(){
 // Large playable Dust II-inspired layout: T spawn -> mid -> A/B routes.
 worldSolids=[];bots=[];
 scene=new THREE.Scene();scene.background=new THREE.Color(0xd9e7f2);scene.fog=new THREE.Fog(0xd9e7f2,105,230);
 camera=new THREE.PerspectiveCamera(76,innerWidth/innerHeight,.08,220);camera.position.set(0,1.68,34);camera.rotation.order='YXZ';
 renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));renderer.setSize(innerWidth,innerHeight);
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.55;game.replaceChildren(renderer.domElement);
 // Bright outdoor daylight setup with soft fill so walls and player models stay visible.
 scene.add(new THREE.HemisphereLight(0xf3f7ff,0xb0a18a,2.35));
 scene.add(new THREE.AmbientLight(0xffffff,1.15));
 const fill=new THREE.DirectionalLight(0xd8e8ff,1.35);fill.position.set(30,18,-35);scene.add(fill);
 const sun=new THREE.DirectionalLight(0xffe8c5,4.2);sun.position.set(-32,55,24);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
 sun.shadow.camera.left=-65;sun.shadow.camera.right=65;sun.shadow.camera.top=65;sun.shadow.camera.bottom=-65;sun.shadow.bias=-0.00025;sun.shadow.normalBias=0.035;sun.shadow.radius=5;scene.add(sun);
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(150,150),sand);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
 // Perimeter and T spawn courtyard (south)
 addWall(-29,16,1,48,6);addWall(29,16,1,48,6);addWall(0,40,58,1,6);
 addWall(-16,1,26,1,5);addWall(16,1,26,1,5);
 // Middle lane and mid doors
 addWall(-10,-10,1,22,5);addWall(10,-10,1,22,5);
 addWall(-19,-22,20,1,5);addWall(19,-22,20,1,5);
 addBox(-2.5,2.2,-13,1.4,4.4,.5,wood,true);addBox(2.5,2.2,-13,1.4,4.4,.5,wood,true);
 addBox(0,4.45,-13,5.4,.55,.8,darkStone,true); // lintel above open mid doors
 // B tunnels (west corridor) and B site
 addWall(-22,-2,1,30,5);addWall(-15,-2,1,30,5);addWall(-18.5,-17,8,1,5);
 addWall(-22,-29,1,16,5);addWall(-15,-29,1,16,5);
 addBox(-18.5,2.1,-35,8,4.2,.8,paleStone,true);
 // B site courtyard / cover
 addWall(-22,-43,1,15,5);addWall(-7,-43,1,15,5);addWall(-14.5,-50,16,1,5);
 addBox(-14,1.2,-40,4.8,2.4,2.8,blueMetal,true);addBox(-9,1,-46,3.5,2,2.4,wood,true);
 // A long east corridor and A site
 addWall(16,-3,1,36,5);addWall(24,-3,1,36,5);
 addWall(20,-22,8,1,5);addWall(20,-39,8,1,5);
 addBox(20,2.1,-30,7.6,4.2,.65,paleStone,true); // long corner
 addBox(18,1.1,-37,3.5,2.2,2.4,wood,true);
 addWall(10,-49,1,16,5);addWall(29,-49,1,16,5);addWall(19.5,-57,20,1,5);
 addBox(13,1.4,-48,4,2.8,3,blueMetal,true);addBox(23,1.2,-52,4,2.4,3,redMetal,true);
 // Short A / catwalk raised platform
 addBox(4,1.1,-25,9,.35,7,paleStone,true);addBox(8,1.1,-32,8,.35,6,paleStone,true);
 addWall(4,-29,1,8,3.6);addWall(12,-29,1,8,3.6);
 // CT spawn (north-east)
 addWall(4,-64,50,1,6);addWall(30,-57,1,14,6);addWall(4,-50,30,1,5);
 // architectural details: parapets, columns, stairs, balconies
 for(let x=-25;x<=25;x+=8){addBox(x,3.25,38,.32,.5,.35,metal,false);addBox(x,3.25,-56,.32,.5,.35,metal,false)}
 for(const [x,z] of [[-25,8],[-25,-8],[25,8],[25,-10],[5,-55],[27,-45]]){
  addBox(x,2.4,z,.55,4.8,.65,paleStone,true);addBox(x,4.9,z,.8,.25,.9,darkStone,false);
 }
 // crates, barrels, sandbags and bombsite markers
 for(const [x,z,w,h] of [[-18,10,2.4,1.5],[-23,-34,2.6,1.6],[-11,-38,2.2,1.5],[17,-45,2.4,1.7],[25,-34,2.5,1.5],[1,-8,2,1.3],[7,18,2.5,1.5]]){
  addBox(x,h/2,z,w,h,1.8,wood,true);
  for(let k=-1;k<=1;k++)addBox(x+k*w/3,h+.03,z,.035,.06,1.82,metal,false);
 }
 for(const [x,z] of [[-20,-43],[-10,-47],[17,-53],[25,-48],[4,12],[-5,14]]){
  addCylinder(x,.7,z,.48,1.4,blueMetal);
  for(let y=.3;y<1.2;y+=.4){const ring=new THREE.Mesh(new THREE.TorusGeometry(.48,.025,6,24),metal);ring.rotation.x=Math.PI/2;ring.position.set(x,y,z);scene.add(ring)}
 }
 // BOMB SITE labels and map callouts
 label('B SITE',-14,4.2,-47,'#e8c77d');label('A SITE',20,4.4,-54,'#e8c77d');
 label('MID',0,4.4,-5);label('B TUNNELS',-18.5,4.1,-22);label('LONG A',20,4.2,-17);label('CT SPAWN',7,4.5,-59);label('T SPAWN',0,4.4,34);
 // Desert skyline and distant silhouettes
 for(let i=0;i<26;i++){
  const x=-65+i*5.2,h=6+Math.random()*12,w=3+Math.random()*4;
  addBox(x,h/2,-73,w,h,5,mat(i%3?0x887e6c:0x716b5f),false);
 }
 for(let i=0;i<20;i++){
  const x=-65+Math.random()*130,z=-65+Math.random()*115;
  if(Math.abs(x)<30&&z<40&&z>-60)continue;
  const trunk=addCylinder(x,.9,z,.18,1.8,mat(0x5c4835));const crown=new THREE.Mesh(new THREE.SphereGeometry(1.4,8,6),mat(0x6d7651));crown.position.set(x,2.2,z);scene.add(crown);
 }
 bots=[];
 clock=new THREE.Clock();
}
function loadModel(url){
 if(modelCache[url])return modelCache[url];
 modelCache[url]=new Promise((resolve,reject)=>loader.load(url,g=>resolve(g),undefined,e=>reject(e)));
 return modelCache[url];
}
function makeFallbackSoldier(team='enemy'){
 const g=new THREE.Group(),uniform=mat(team==='enemy'?0x746247:0x394c55,.92),vest=mat(team==='enemy'?0x34352f:0x26343a,.9),skin=mat(0x9b795e,.9),helmet=mat(team==='enemy'?0x514b3d:0x293b43,.7,.15);
 const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.29,.62,5,9),uniform);torso.position.y=1.05;g.add(torso);
 const chest=new THREE.Mesh(new THREE.BoxGeometry(.62,.48,.36),vest);chest.position.set(0,1.13,0);g.add(chest);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.205,16,12),skin);head.position.y=1.63;g.add(head);
 const cap=new THREE.Mesh(new THREE.SphereGeometry(.22,16,8,0,Math.PI*2,0,Math.PI/2),helmet);cap.position.y=1.72;g.add(cap);
 for(const s of [-1,1]){
  const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.12,.55,4,8),uniform);leg.position.set(s*.17,.38,0);g.add(leg);
  const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.105,.48,4,8),uniform);arm.position.set(s*.38,1.1,0);arm.rotation.z=-s*.18;g.add(arm);
  const boot=new THREE.Mesh(new THREE.BoxGeometry(.25,.13,.38),darkMat);boot.position.set(s*.17,.08,-.08);g.add(boot);
 }
 g.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});return g;
}
const darkMat=mat(0x181b1c,.8);
async function makeSoldier(team='enemy'){
 const url=team==='enemy'?MODEL.enemy:MODEL.soldier;
 try{
  const gltf=await loadModel(url);const model=cloneSkeleton(gltf.scene);
  const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3());
  const scale=1.82/Math.max(size.y,.01);model.scale.setScalar(scale);
  const scaled=new THREE.Box3().setFromObject(model);model.position.y-=scaled.min.y;
  model.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;if(o.material)o.material=o.material.clone()}});
  return model;
 }catch(err){console.warn('Soldier GLB failed, using fallback:',err);return makeFallbackSoldier(team)}
}
async function spawnBot(x,z,index){
 const model=await makeSoldier('enemy');if(!started||!scene)return;
 const root=new THREE.Group();root.add(model);root.position.set(x,0,z);root.userData={hp:100,alive:true,cool:1+Math.random()*2,phase:Math.random()*7,baseX:x,baseZ:z,walk:Math.random()*6,team:'enemy'};
 scene.add(root);bots.push(root);
}
function buildWeapon(){
 weapon=new THREE.Group();camera.add(weapon);weapon.position.set(.34,-.31,-.58);weapon.rotation.y=-.08;
 const fallback=()=>{
  const body=new THREE.Mesh(new THREE.BoxGeometry(.14,.14,.58),darkMat);body.position.set(0,0,0);weapon.add(body);
  const stock=new THREE.Mesh(new THREE.BoxGeometry(.14,.13,.32),wood);stock.position.set(0,-.02,.39);weapon.add(stock);
  const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.65,12),metal);barrel.rotation.x=Math.PI/2;barrel.position.set(0,.04,-.55);weapon.add(barrel);
  const grip=new THREE.Mesh(new THREE.BoxGeometry(.12,.3,.15),darkMat);grip.position.set(0,-.18,.04);grip.rotation.x=-.2;weapon.add(grip);
 };
 fallback();
 loadModel(MODEL.rifle).then(g=>{
  if(!weapon)return;weapon.clear();const m=cloneSkeleton(g.scene);
  const b=new THREE.Box3().setFromObject(m),s=b.getSize(new THREE.Vector3());
  const scale=.95/Math.max(s.x,s.y,s.z);m.scale.setScalar(scale);
  const center=b.getCenter(new THREE.Vector3());m.position.set(-center.x*scale,-center.y*scale,-center.z*scale);
  m.rotation.y=Math.PI;weapon.add(m);m.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
 }).catch(()=>{});
 flash=new THREE.PointLight(0xffb35b,0,5);flash.position.set(0,.03,-.95);weapon.add(flash);
}
function updateHud(){
 $('health').textContent=health;$('kills').textContent=kills;$('mag').textContent=mag;$('reserve').textContent=reserve;
 const z=$('zone');if(z)z.textContent=zone;
}
function notice(t){const n=$('notice');if(n)n.textContent=t}
function getZone(){
 const x=camera.position.x,z=camera.position.z;
 if(z>18)return 'T SPAWN';
 if(z>-8&&Math.abs(x)<10)return 'MID';
 if(x<-12&&z<-20)return z<-36?'B SITE':'B TUNNELS';
 if(x>12&&z<-42)return 'A SITE';
 if(x>13&&z<-10)return 'LONG A';
 if(x>0&&x<14&&z<-22)return 'SHORT A';
 if(z<-55)return 'CT SPAWN';
 return 'DUST II';
}
function startGame(){
 menu.style.display='none';$('panel').style.display='none';game.style.display='block';hud.style.display='block';pause.style.display='none';
 health=100;kills=0;mag=30;reserve=90;reloading=false;gameOver=false;yaw=0;pitch=0;zone='T SPAWN';updateHud();
 createDustII();buildWeapon();started=true;locked=false;
 for(let i=0;i<8;i++){const spots=[[-19,-39],[-14,-27],[-3,-4],[4,-16],[19,-24],[20,-46],[0,-54],[-18,5]];spawnBot(spots[i][0],spots[i][1],i)}
 renderer.domElement.requestPointerLock();sound('click');
  // Start the render loop so the 3D world is actually drawn.
  animate();
}
function exitGame(){
 if(document.pointerLockElement)document.exitPointerLock();started=false;locked=false;gameOver=false;
 if(renderer){renderer.dispose();renderer=null}game.replaceChildren();game.style.display='none';hud.style.display='none';pause.style.display='none';menu.style.display='block';
}
function reload(){
 if(reloading||mag===30||reserve<=0||!started)return;reloading=true;notice('RELOADING');sound('reload');
 setTimeout(()=>{if(!started)return;const n=Math.min(30-mag,reserve);mag+=n;reserve-=n;reloading=false;notice('');updateHud()},1450);
}
function particles(point,color=0xffbd65,count=9){
 const geo=new THREE.BufferGeometry(),p0=[],vel=[];
 for(let i=0;i<count;i++){p0.push(point.x,point.y,point.z);vel.push((Math.random()-.5)*3,Math.random()*2.2,(Math.random()-.5)*3)}
 geo.setAttribute('position',new THREE.Float32BufferAttribute(p0,3));
 const p=new THREE.Points(geo,new THREE.PointsMaterial({color,size:.07,transparent:true,opacity:.9}));scene.add(p);let life=0;
 function tick(){life+=.045;const a=geo.attributes.position;for(let i=0;i<count;i++){a.array[i*3]+=vel[i*3]*.045;a.array[i*3+1]+=vel[i*3+1]*.045;a.array[i*3+2]+=vel[i*3+2]*.045}a.needsUpdate=true;p.material.opacity=1-life/1.1;if(life<1.1&&started)requestAnimationFrame(tick);else{scene.remove(p);geo.dispose()}}tick();
}
function fire(){
 if(!started||!locked||reloading||gameOver)return;
 if(mag<=0){reload();return}mag--;updateHud();sound('shot');
 weapon.position.z=-.53;weapon.rotation.x=-.035;flash.intensity=5;muzzleTimer=.07;
 raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
 const candidates=bots.filter(b=>b.userData.alive),hits=raycaster.intersectObjects(candidates,true);
 if(hits.length){
  const hit=hits[0],bot=candidates.find(b=>{let p=hit.object;while(p){if(p===b)return true;p=p.parent}return false});
  if(bot&&hit.distance<65){bot.userData.hp-=hit.point.y>1.45?100:50;sound('hit');particles(hit.point,0xd9bd91,6);
   if(bot.userData.hp<=0){bot.userData.alive=false;scene.remove(bot);kills++;updateHud();notice('ENEMY ELIMINATED');setTimeout(()=>{if(started)notice('')},800)}
  }
 }
}
function collide(next){
 // Player capsule approximated by a small circle against static wall AABBs.
 const radius=.42,px=next.x,pz=next.z;
 for(const b of worldSolids){
  if(px+radius>b.min.x&&px-radius<b.max.x&&pz+radius>b.min.z&&pz-radius<b.max.z)return true;
 }
 return false;
}
function animate(){
 if(!renderer)return;requestAnimationFrame(animate);
 const dt=Math.min(clock.getDelta(),.04),time=clock.elapsedTime;
 if(muzzleTimer>0){muzzleTimer-=dt;if(muzzleTimer<=0&&weapon){weapon.position.z=-.58;weapon.rotation.x=0;flash.intensity=0}}
 if(locked&&started&&!gameOver){
  const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),move=new THREE.Vector3();
  if(keys.w)move.add(forward);if(keys.s)move.sub(forward);if(keys.d)move.add(right);if(keys.a)move.sub(right);
  const moving=move.lengthSq()>0;if(moving)move.normalize().multiplyScalar(keys.shift?7.2:4.8);
  const next=camera.position.clone();next.x+=move.x*dt;next.z+=move.z*dt;
  if(!collide(next)){camera.position.x=clamp(next.x,-27,27);camera.position.z=clamp(next.z,-61,38)}
  else{const nx=camera.position.clone();nx.x+=move.x*dt;if(!collide(nx))camera.position.x=nx.x;const nz=camera.position.clone();nz.z+=move.z*dt;if(!collide(nz))camera.position.z=nz.z}
  camera.position.y=1.68+(moving?Math.sin(time*(keys.shift?15:10))*.025:0);camera.rotation.set(pitch,yaw,0,'YXZ');
  weapon.position.y=-.31+(moving?Math.sin(time*10)*.014:0);zone=getZone();updateHud();
  bots.forEach(bot=>{
   if(!bot.userData.alive)return;
   const dx=camera.position.x-bot.position.x,dz=camera.position.z-bot.position.z,d=Math.hypot(dx,dz);
   bot.rotation.y=Math.atan2(dx,dz);bot.userData.cool+=dt;bot.userData.walk+=dt;
   if(d>5&&d<32){const step=Math.min(dt*.8,(d-4)*.04);bot.position.x+=(dx/d)*step;bot.position.z+=(dz/d)*step}
   bot.position.x+=Math.sin(time*.7+bot.userData.phase)*dt*.12;
   if(d<24&&bot.userData.cool>3.2){bot.userData.cool=0;health=Math.max(0,health-4);updateHud();notice('UNDER FIRE');setTimeout(()=>{if(started&&!gameOver)notice('')},420);
    if(health<=0){gameOver=true;document.exitPointerLock();notice('MISSION FAILED');pause.style.display='flex';const title=pause.querySelector('h2');if(title)title.textContent='MISSION FAILED'}
   }
  });
 }
 renderer.render(scene,camera);
}
addEventListener('keydown',e=>{
 keys[e.key.toLowerCase()]=true;
 if(e.key==='Escape'&&started&&!locked)pause.style.display='flex';
 if(e.key.toLowerCase()==='r')reload();
});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
addEventListener('mousemove',e=>{if(!locked)return;yaw-=e.movementX*.0021;pitch=clamp(pitch-e.movementY*.0021,-1.42,1.42)});
addEventListener('mousedown',e=>{if(e.button===0)fire()});
document.addEventListener('pointerlockchange',()=>{
 locked=!!renderer&&document.pointerLockElement===renderer.domElement;
 if(started&&!locked)pause.style.display='flex';else if(!gameOver)pause.style.display='none';
});
$('play').onclick=startGame;$('training').onclick=startGame;
$('settings').onclick=()=>showPanel('SETTINGS','<div class="setting">GRAPHICS <b>HIGH</b></div><div class="setting">3D MODELS <b>GLB / GLTF</b></div><div class="setting">MOUSE SENSITIVITY <b>0.0021</b></div><p style="color:#89969a">GLB modellar CDN orqali yuklanadi. Birinchi ochilishda yuklanish biroz vaqt olishi mumkin.</p>');
$('about').onclick=()=>showPanel('HOW TO PLAY','<div class="setting"><b>W A S D</b> — move</div><div class="setting"><b>MOUSE</b> — aim</div><div class="setting"><b>LEFT CLICK</b> — fire</div><div class="setting"><b>R</b> — reload</div><div class="setting"><b>SHIFT</b> — run</div><div class="setting"><b>ESC</b> — pause</div><p style="color:#aab5b8">Dust II: T Spawn, Mid, Long A, Short A, B Tunnels, A Site, B Site, CT Spawn.</p>');
function showPanel(title,body){$('panelTitle').textContent=title;$('panelBody').innerHTML=body;$('panel').style.display='block';sound('ui')}
$('back').onclick=()=>$('panel').style.display='none';
$('resume').onclick=()=>{if(gameOver){exitGame();return}pause.style.display='none';renderer.domElement.requestPointerLock()};
$('exit').onclick=exitGame;
loader=new GLTFLoader();
addEventListener('resize',()=>{if(camera&&renderer){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)}});
