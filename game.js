import * as THREE from 'three';
const $=id=>document.getElementById(id);
const game=$('game'),menu=$('menu'),hud=$('hud'),pause=$('pause');
let scene,camera,renderer,clock,started=false,locked=false,health=100,kills=0,mag=30,reserve=90,reloading=false;
let yaw=0,pitch=0,weapon,flash,raycaster=new THREE.Raycaster(),bots=[],keys={},audioCtx;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function sound(kind){
 try{audioCtx ||= new AudioContext();if(audioCtx.state==='suspended')audioCtx.resume();const t=audioCtx.currentTime;
 const osc=audioCtx.createOscillator(),gain=audioCtx.createGain(),filter=audioCtx.createBiquadFilter();osc.connect(filter);filter.connect(gain);gain.connect(audioCtx.destination);
 filter.type='lowpass';filter.frequency.value=kind==='shot'?1100:3200;
 if(kind==='shot'){osc.type='sawtooth';osc.frequency.setValueAtTime(150,t);osc.frequency.exponentialRampToValueAtTime(38,t+.16);gain.gain.setValueAtTime(.28,t);gain.gain.exponentialRampToValueAtTime(.001,t+.2);osc.start(t);osc.stop(t+.21)}
 else if(kind==='reload'){osc.type='square';osc.frequency.setValueAtTime(350,t);osc.frequency.setValueAtTime(210,t+.15);osc.frequency.setValueAtTime(490,t+.36);gain.gain.setValueAtTime(.08,t);gain.gain.exponentialRampToValueAtTime(.001,t+.48);osc.start(t);osc.stop(t+.5)}
 else{osc.type='triangle';osc.frequency.setValueAtTime(kind==='hit'?720:520,t);osc.frequency.exponentialRampToValueAtTime(190,t+.12);gain.gain.setValueAtTime(.09,t);gain.gain.exponentialRampToValueAtTime(.001,t+.14);osc.start(t);osc.stop(t+.15)}
 }catch(e){}
}
function canvasTexture(base,noise=45){
 const c=document.createElement('canvas');c.width=256;c.height=256;const x=c.getContext('2d');x.fillStyle=base;x.fillRect(0,0,256,256);
 for(let i=0;i<4500;i++){const a=Math.random()*noise/255;x.fillStyle=Math.random()>.5?'rgba(255,255,255,'+a+')':'rgba(0,0,0,'+a+')';x.fillRect(Math.random()*256,Math.random()*256,1+Math.random()*3,1+Math.random()*3)}
 const tex=new THREE.CanvasTexture(c);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.colorSpace=THREE.SRGBColorSpace;return tex;
}
function material(color,rough=.85,metal=0){return new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal})}
function addBox(x,y,z,sx,sy,sz,mat,solid=true){
 const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);if(solid)m.userData.solid=true;return m;
}
const concrete=new THREE.MeshStandardMaterial({map:canvasTexture('#77766d',65),roughness:.98});
const plaster=new THREE.MeshStandardMaterial({map:canvasTexture('#a49b83',45),roughness:.96});
const metal=material(0x333b3d,.38,.72),darkMetal=material(0x171d20,.3,.8),wood=new THREE.MeshStandardMaterial({map:canvasTexture('#70553b',55),roughness:.9});
function makeBot(x,z){
 const g=new THREE.Group(),uniform=material(0x343f43,.9),vest=material(0x20282a,.95),skin=material(0x9d795f,.95);
 const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.31,.65,4,8),uniform);torso.position.y=1.03;torso.castShadow=true;g.add(torso);
 const chest=new THREE.Mesh(new THREE.BoxGeometry(.66,.48,.38),vest);chest.position.set(0,1.12,0);chest.castShadow=true;g.add(chest);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.22,16,12),skin);head.position.y=1.65;head.castShadow=true;g.add(head);
 const helmet=new THREE.Mesh(new THREE.SphereGeometry(.235,16,8,0,Math.PI*2,0,Math.PI/2),material(0x303b3b,.6,.25));helmet.position.y=1.72;g.add(helmet);
 for(const side of [-1,1]){const leg=new THREE.Mesh(new THREE.BoxGeometry(.22,.68,.25),uniform);leg.position.set(side*.17,.36,0);leg.castShadow=true;g.add(leg);const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.105,.48,3,7),uniform);arm.position.set(side*.39,1.08,-.04);arm.rotation.z=side*-.18;g.add(arm)}
 g.position.set(x,0,z);g.userData={hp:100,alive:true,cool:Math.random()*2.5,phase:Math.random()*6};scene.add(g);bots.push(g);
}
function buildMap(){
 scene=new THREE.Scene();scene.background=new THREE.Color(0x9ba6a4);scene.fog=new THREE.FogExp2(0x9ba6a4,.012);
 camera=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,.08,180);camera.position.set(0,1.68,13);camera.rotation.order='YXZ';
 renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.setSize(innerWidth,innerHeight);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;game.replaceChildren(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xdce8ef,0x514a3c,1.7));
 const sun=new THREE.DirectionalLight(0xffe0b2,3.2);sun.position.set(-18,28,12);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-35;sun.shadow.camera.right=35;sun.shadow.camera.top=35;sun.shadow.camera.bottom=-35;scene.add(sun);
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(100,100),concrete);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
 // Dusty industrial training map
 addBox(0,2,-25,54,4,1,plaster);addBox(-27,2,0,1,4,52,plaster);addBox(27,2,0,1,4,52,plaster);addBox(0,2,26,54,4,1,plaster);
 // wall trim and structural columns
 for(let x=-24;x<=24;x+=8){addBox(x,3.6,-24.35,.24,.45,.12,metal,false);addBox(x,3.6,24.35,.24,.45,.12,metal,false)}
 for(let i=-2;i<=2;i++){
  addBox(i*8,1.25,-8,3.2,2.5,3,plaster);addBox(i*8+3,1.1,5,2.3,2.2,2.4,wood);addBox(i*8-2,.8,16,3,1.6,2.5,concrete);
 }
 // shipping containers with ribs
 for(const [x,z,color] of [[-14,-17,0x53605d],[14,-16,0x6d5943]]){
  const cont=addBox(x,1.5,z,8,3,4,material(color,.72,.25));
  for(let j=-3.5;j<=3.5;j+=.7)addBox(x+j,1.5,z-2.04,.045,2.85,.06,metal,false);
  addBox(x,3.05,z,8.1,.12,4.1,darkMetal,false);
 }
 // pallets, barrels and cover
 for(const [x,z] of [[-8,1],[9,10],[-17,10],[17,-4]]){
  const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,1.15,16),material(0x59635e,.65,.45));barrel.position.set(x,.58,z);barrel.castShadow=true;barrel.receiveShadow=true;scene.add(barrel);
  for(let y=.25;y<1;y+=.35){const ring=new THREE.Mesh(new THREE.TorusGeometry(.42,.025,6,20),metal);ring.rotation.x=Math.PI/2;ring.position.set(x,y,z);scene.add(ring)}
 }
 // ground warning stripes
 for(let z=-20;z<22;z+=5){const stripe=addBox(0,.012,z,.12,.018,2.2,material(0xd0b26c),false);stripe.castShadow=false}
 // sky light haze and distant silhouettes
 for(let i=0;i<14;i++){const h=3+Math.random()*5;addBox(-38+i*6,h/2,-34,4,h,2,material(0x687375),false)}
 buildWeapon();bots=[];for(let i=0;i<7;i++)makeBot((Math.random()-.5)*35,-7-Math.random()*15);
 clock=new THREE.Clock();animate();
}
function buildWeapon(){
 weapon=new THREE.Group();const receiver=addWeaponBox(.0,0,0,.17,.17,.62,darkMetal),woodStock=addWeaponBox(0,-.015,.47,.16,.15,.48,wood),barrel=addWeaponBox(0,.045,-.55,.07,.07,.72,metal),handguard=addWeaponBox(0,.04,-.27,.19,.13,.4,material(0x282d2b,.8));
 addWeaponBox(0,-.16,.12,.13,.32,.18,darkMetal).rotation.x=-.16;
 addWeaponBox(0,.13,-.06,.08,.09,.2,darkMetal);addWeaponBox(0,-.1,-.03,.12,.08,.22,metal);
 const magMesh=addWeaponBox(0,-.22,-.03,.12,.3,.18,darkMetal);magMesh.rotation.x=-.12;
 const muzzle=new THREE.PointLight(0xffa34a,0,4);muzzle.position.set(0,.04,-.95);weapon.add(muzzle);flash=muzzle;
 weapon.position.set(.37,-.34,-.65);camera.add(weapon);scene.add(camera);
}
function addWeaponBox(x,y,z,sx,sy,sz,mat){const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),mat);m.position.set(x,y,z);m.castShadow=true;weapon.add(m);return m}
function updateHud(){$('health').textContent=health;$('kills').textContent=kills;$('mag').textContent=mag;$('reserve').textContent=reserve}
function notice(t){$('notice').textContent=t}
function startGame(){menu.style.display='none';$('panel').style.display='none';game.style.display='block';hud.style.display='block';pause.style.display='none';health=100;kills=0;mag=30;reserve=90;reloading=false;yaw=0;pitch=0;updateHud();buildMap();started=true;renderer.domElement.requestPointerLock();sound('click')}
function exitGame(){document.exitPointerLock();started=false;locked=false;game.style.display='none';hud.style.display='none';pause.style.display='none';menu.style.display='block'}
function reload(){if(reloading||mag===30||reserve<=0)return;reloading=true;notice('RELOADING');sound('reload');setTimeout(()=>{if(!started)return;const n=Math.min(30-mag,reserve);mag+=n;reserve-=n;reloading=false;notice('');updateHud()},1450)}
function particles(point,color=0xffbd65,count=8){
 const geo=new THREE.BufferGeometry(),positions=[],vel=[];
 for(let i=0;i<count;i++){positions.push(point.x,point.y,point.z);vel.push((Math.random()-.5)*3,Math.random()*2,(Math.random()-.5)*3)}
 geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));const p=new THREE.Points(geo,new THREE.PointsMaterial({color,size:.075,transparent:true,opacity:.9}));scene.add(p);let life=0;
 function tick(){life+=.04;const a=geo.attributes.position;for(let i=0;i<count;i++){a.array[i*3]+=vel[i*3]*.04;a.array[i*3+1]+=vel[i*3+1]*.04;a.array[i*3+2]+=vel[i*3+2]*.04}a.needsUpdate=true;p.material.opacity=1-life/1.1;if(life<1.1&&started)requestAnimationFrame(tick);else{scene.remove(p);geo.dispose()}}tick();
}
function fire(){
 if(!started||!locked||reloading)return;if(mag<=0){reload();return}mag--;updateHud();sound('shot');
 weapon.position.z=-.59;weapon.rotation.x=-.035;flash.intensity=5;setTimeout(()=>{if(weapon){weapon.position.z=-.65;weapon.rotation.x=0}if(flash)flash.intensity=0},65);
 raycaster.setFromCamera(new THREE.Vector2(0,0),camera);const targets=bots.filter(b=>b.userData.alive);
 const hits=raycaster.intersectObjects(targets.flatMap(b=>b.children),false);
 if(hits.length){const obj=hits[0].object;let bot=obj;while(bot&&!bot.userData?.alive)bot=bot.parent;if(bot?.userData?.alive){bot.userData.hp-=obj.position.y>1.4?100:50;sound('hit');particles(hits[0].point,0xd7b68c,5);if(bot.userData.hp<=0){bot.userData.alive=false;scene.remove(bot);kills++;updateHud();notice('TARGET ELIMINATED');setTimeout(()=>notice(''),800);if(bots.every(b=>!b.userData.alive)){for(let i=0;i<7;i++)makeBot((Math.random()-.5)*35,-7-Math.random()*15)}}}}
}
function animate(){
 if(!renderer)return;requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.04),time=clock.elapsedTime;
 if(locked&&started){
  const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),move=new THREE.Vector3();
  if(keys.w)move.add(forward);if(keys.s)move.sub(forward);if(keys.d)move.add(right);if(keys.a)move.sub(right);
  const moving=move.lengthSq()>0;if(moving)move.normalize().multiplyScalar(keys.shift?7.8:5.1);
  camera.position.addScaledVector(move,dt);camera.position.x=clamp(camera.position.x,-23,23);camera.position.z=clamp(camera.position.z,-22,23);
  camera.position.y=1.68+(moving?Math.sin(time*(keys.shift?15:10))*.025:0);camera.rotation.set(pitch,yaw,0,'YXZ');
  weapon.position.y=-.34+(moving?Math.sin(time*10)*.012:0);
  bots.forEach(bot=>{if(!bot.userData.alive)return;const dx=camera.position.x-bot.position.x,dz=camera.position.z-bot.position.z,d=Math.hypot(dx,dz);bot.rotation.y=Math.atan2(dx,dz);bot.userData.cool+=dt;bot.position.x+=Math.sin(time*.7+bot.userData.phase)*dt*.18;if(d<19&&bot.userData.cool>3.1){bot.userData.cool=0;health=Math.max(0,health-5);updateHud();notice('UNDER FIRE');setTimeout(()=>notice(''),500);if(health<=0){document.exitPointerLock();notice('MISSION FAILED')}}});
 }
 renderer.render(scene,camera);
}
addEventListener('keydown',e=>{keys[e.key.toLowerCase()]=true;if(e.key==='Escape'&&started&&!locked)pause.style.display='flex';if(e.key.toLowerCase()==='r')reload()});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
addEventListener('mousemove',e=>{if(!locked)return;yaw-=e.movementX*.0021;pitch=clamp(pitch-e.movementY*.0021,-1.45,1.45)});
addEventListener('mousedown',e=>{if(e.button===0)fire()});
document.addEventListener('pointerlockchange',()=>{locked=!!renderer&&document.pointerLockElement===renderer.domElement;if(started&&!locked)pause.style.display='flex';else pause.style.display='none'});
$('play').onclick=startGame;$('training').onclick=startGame;
$('settings').onclick=()=>showPanel('SETTINGS','<div class="setting">GRAPHICS &nbsp; <b>HIGH</b></div><div class="setting">AUDIO &nbsp; <b>ON</b></div><div class="setting">MOUSE SENSITIVITY &nbsp; <b>0.0021</b></div><p style="color:#89969a">Yuqori sifatli soyalar va materiallar yoqilgan.</p>');
$('about').onclick=()=>showPanel('HOW TO PLAY','<div class="setting"><b>W A S D</b> — move</div><div class="setting"><b>MOUSE</b> — aim</div><div class="setting"><b>LEFT CLICK</b> — fire</div><div class="setting"><b>R</b> — reload</div><div class="setting"><b>SHIFT</b> — run</div><div class="setting"><b>ESC</b> — pause</div>');
function showPanel(title,body){$('panelTitle').textContent=title;$('panelBody').innerHTML=body;$('panel').style.display='block';sound('ui')}
$('back').onclick=()=>$('panel').style.display='none';$('resume').onclick=()=>{pause.style.display='none';renderer.domElement.requestPointerLock()};$('exit').onclick=exitGame;
addEventListener('resize',()=>{if(camera&&renderer){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)}});
