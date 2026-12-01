'use strict';

// Factory Empire — standalone browser idle game, without a server.
const STORAGE_KEY = 'factory-empire-save-v1';
const OFFLINE_CAP_SECONDS = 8 * 60 * 60;
const PATENT_EUROS = 30_000_000; // base earnings threshold for patents
const MACHINE_TYPES = [
  { name:'Werkbank', icon:'🔨', revenue:2, duration:2, cost:10, managerCost:90, managerName:'Sam de Smid' },
  { name:'Boormachine', icon:'🛠️', revenue:16, duration:4, cost:120, managerCost:750, managerName:'Bo de Bouwer' },
  { name:'CNC-machine', icon:'⚙️', revenue:115, duration:6, cost:1100, managerCost:6000, managerName:'Cees de CNC-expert' },
  { name:'Lasstraat', icon:'🔥', revenue:900, duration:9, cost:9000, managerCost:48000, managerName:'Lara de Lasser' },
  { name:'Assemblagelijn', icon:'🏗️', revenue:6600, duration:13, cost:72000, managerCost:370000, managerName:'Alex de Assembleur' },
  { name:'Robotarm', icon:'🦾', revenue:52000, duration:18, cost:570000, managerCost:3000000, managerName:'Robin de Robotexpert' },
  { name:'Smart Factory', icon:'🧠', revenue:410000, duration:25, cost:4600000, managerCost:24000000, managerName:'Kim de Data-engineer' },
  { name:'Mega-industrie', icon:'🏭', revenue:3400000, duration:35, cost:39000000, managerCost:195000000, managerName:'Max de Fabrieksbaas' },
  { name:'Nanofabriek', icon:'🔬', revenue:29000000, duration:48, cost:320000000, managerCost:1600000000, managerName:'Nina de Nano-specialist' },
  { name:'Ruimtefabriek', icon:'🚀', revenue:240000000, duration:65, cost:2700000000, managerCost:14000000000, managerName:'Nova de Ruimtebouwer' }
];
const MILESTONES = [25, 50, 100, 200, 400, 800];
// Separate permanent upgrades for each machine, available after buying at least one.
// Twenty-upgrade repeating rotation: 60% ×2, 25% ×3, 10% ×4, 5% ×10.
// Bigger boosts are spaced out rather than appearing every four upgrades.
const PROFIT_STEPS = [2,2,3,2,4,2,3,2,2,10,2,3,2,4,2,3,2,2,3,2];
const SPEED_STEPS = [.8, .75, .6, .5]; // 20%, 25%, 40%, 50% shorter per upgrade
// Global upgrades affect ALL machines, including managed/offline production.
const GLOBAL_PROFIT_STEPS = PROFIT_STEPS;
const GLOBAL_SPEED_STEPS = [.8, .75, .6, .5];
const MAX_GLOBAL_UPGRADES = 16;
// A single price-sorted catalog. Legacy counters retain their original bonuses.
const UPGRADE_CATALOG = (() => {
  const items=[];
  for(let round=0;round<20;round++){
    const scale=75**round;
    for(let i=0;i<MACHINE_TYPES.length;i++){
      const d=MACHINE_TYPES[i];
      const step=round===0?2:PROFIT_STEPS[(round*3+i)%PROFIT_STEPS.length];
      items.push({id:`m${i}-profit-${round}`,i,type:'profit',round,step,cost:Math.ceil(d.cost*12*scale)});
      items.push({id:`m${i}-speed-${round}`,i,type:'speed',round,step:SPEED_STEPS[round%SPEED_STEPS.length],cost:Math.ceil(d.cost*180*scale)});
    }
    items.push({id:`all-profit-${round}`,i:null,type:'profit',round,step:round%10===9?10:round%5===4?4:2,cost:Math.ceil(5000*scale)});
    items.push({id:`all-speed-${round}`,i:null,type:'speed',round,step:GLOBAL_SPEED_STEPS[round%GLOBAL_SPEED_STEPS.length],cost:Math.ceil(12000*scale)});
  }
  items.forEach(u=>u.cost*=25);
  items.sort((a,b)=>a.cost-b.cost);
  for(let i=0;i<items.length;i++){
    if(i && items[i].cost<items[i-1].cost*1.26)items[i].cost=Math.ceil(items[i-1].cost*1.26);
    items[i].number=i+1;
  }
  return items;
})();
const UPGRADE_BY_ID=new Map(UPGRADE_CATALOG.map(u=>[u.id,u]));
function legacyBought(u){
  return u.round < (u.i===null?game.globalUpgrades[u.type]:game.machines[u.i][u.type+'Upgrades']);
}
function isBought(u){return legacyBought(u)||game.catalogPurchased.includes(u.id);}
function catalogFactor(i,type){
  let f=1;
  for(const id of game.catalogPurchased){const u=UPGRADE_BY_ID.get(id);if(u&&u.i===i&&u.type===type&&!legacyBought(u))f*=u.step;}
  return f;
}
function globalFactor(type){
  const steps=type==='profit'?GLOBAL_PROFIT_STEPS:GLOBAL_SPEED_STEPS;
  let factor=1;
  for(let i=0;i<game.globalUpgrades[type];i++)factor*=steps[i%steps.length];
  return factor*catalogFactor(null,type);
}
function profitFactor(i){
  let f=1;
  for(let n=0;n<game.machines[i].profitUpgrades;n++)f*=PROFIT_STEPS[n%PROFIT_STEPS.length];
  return f*catalogFactor(i,'profit');
}
function duration(i){
  let f=1;
  for(let n=0;n<game.machines[i].speedUpgrades;n++)f*=SPEED_STEPS[n%SPEED_STEPS.length];
  return Math.max(.25,MACHINE_TYPES[i].duration*1.3*f*catalogFactor(i,'speed')*globalFactor('speed')*patentTechFactor('speed'));
}
function useful(u){return u.type!=='speed'||(u.i===null?MACHINE_TYPES.some((_,i)=>duration(i)>.2500001):duration(u.i)>.2500001);}
function canBuyUpgrade(u){return !isBought(u)&&useful(u)&&(u.i===null||game.machines[u.i].level>0)&&game.balance>=u.cost;}

const now = () => Date.now();
const $ = id => document.getElementById(id);
const money = n => `€ ${compact(n)}`;
function compact(n) {
  if (!Number.isFinite(n)) return '∞';
  if (Math.abs(n)<1000) return Math.floor(n).toLocaleString('nl-NL');
  let tier=Math.floor(Math.log10(Math.abs(n))/3);
  while(Math.abs(n)<10**(tier*3))tier--;
  let value=n/10**(tier*3);
  if(Math.abs(Math.round(value*100)/100)>=1000){tier++;value/=1000;}
  const suffix=['','k','m','b','t'][tier] ?? String.fromCharCode(97+(tier-5)%26).repeat(2+Math.floor((tier-5)/26));
  return value.toLocaleString('nl-NL',{maximumFractionDigits:2})+' '+suffix;
}
const PATENT_SHOP = [
 {id:'profit2',icon:'💰',name:'Industriële innovatie',description:'Alle machines ×2 winst',cost:1000,profit:2},
 {id:'speed2',icon:'⚡',name:'Turbo-aandrijving',description:'Alle machines ×2 productiesnelheid',cost:5000,speed:.5},
 {id:'capital',icon:'🏦',name:'Startkapitaal',description:'Begin iedere volgende prestige met € 10.000 extra',cost:25000,capital:10000},
 {id:'offline',icon:'🌙',name:'Nachtploeg',description:'+16 uur offline productie',cost:100000,offline:16},
 {id:'profit4',icon:'🏭',name:'Massaproductie',description:'Alle machines ×4 winst',cost:500000,profit:4},
 {id:'speed4',icon:'🚀',name:'Supersnelle productie',description:'Alle machines ×4 productiesnelheid',cost:2000000,speed:.25},
 {id:'profit10',icon:'💎',name:'Industrieel monopolie',description:'Alle machines ×10 winst',cost:10000000,profit:10},
 {id:'capital2',icon:'🏦',name:'Investeringsfonds',description:'Begin iedere volgende prestige met € 1 miljoen extra',cost:50000000,capital:1000000},
 {id:'profit20',icon:'👑',name:'Wereldimperium',description:'Alle machines ×20 winst',cost:250000000,profit:20}
];
// Further permanent technologies, each priced above the previous one.
const EXTRA_PATENT_ROUNDS=8;
for(let r=0;r<EXTRA_PATENT_ROUNDS;r++){
  const base=1e9*100**r;
  const boost=r%4===3?10:r%4===2?4:2;
  PATENT_SHOP.push(
    {id:`tech-${r}-profit`,icon:'🏭',name:`Productieonderzoek ${r+1}`,description:`Alle machines ×${boost} winst`,cost:base,profit:boost},
    {id:`tech-${r}-cost`,icon:'🔧',name:`Efficiënte inkoop ${r+1}`,description:'Alle machines 20% goedkoper',cost:base*2,machineCost:.8},
    {id:`tech-${r}-manager`,icon:'👔',name:`Managementacademie ${r+1}`,description:'Managers 30% goedkoper',cost:base*4,managerCost:.7},
    {id:`tech-${r}-capital`,icon:'🏦',name:`Kapitaalfonds ${r+1}`,description:`+${money(1e9*100**r)} startkapitaal bij prestige`,cost:base*8,capital:1e9*100**r},
    {id:`tech-${r}-offline`,icon:'🌙',name:`Nachtindustrie ${r+1}`,description:'+12 uur offline productie',cost:base*16,offline:12},
    {id:`tech-${r}-global`,icon:'💎',name:`Industrieel tijdperk ${r+1}`,description:`Alle machines ×${r%2?10:4} winst`,cost:base*40,profit:r%2?10:4}
  );
}
// Reprice all technologies without changing their saved IDs.
PATENT_SHOP.forEach((u,i)=>u.cost=Math.ceil(u.cost*40*1.19**i));
const PATENT_VALUE_CATALOG=Array.from({length:100},(_,i)=>({id:`value-${i}`,icon:'📈',name:`Patentwaarde ${i+1}`,description:`+1 procentpunt per patent (naar ${i+3}%)`,cost:Math.ceil(20000*7**i),valueLevel:i}));
const ALL_PATENT_UPGRADES=[...PATENT_SHOP,...PATENT_VALUE_CATALOG].sort((a,b)=>a.cost-b.cost);
for(let i=1;i<ALL_PATENT_UPGRADES.length;i++)ALL_PATENT_UPGRADES[i].cost=Math.max(ALL_PATENT_UPGRADES[i].cost,Math.ceil(ALL_PATENT_UPGRADES[i-1].cost*1.34));
function patentTechFactor(type){return PATENT_SHOP.reduce((f,u)=>f*(game.patentTech.includes(u.id)?(u[type]??1):1),1);}
function patentTechSum(type){return PATENT_SHOP.reduce((s,u)=>s+(game.patentTech.includes(u.id)?(u[type]??0):0),0);}
function offlineCap(){return OFFLINE_CAP_SECONDS+patentTechSum('offline')*3600;}
function patentBought(u){return u.valueLevel!==undefined?u.valueLevel<game.patentValueUpgrades:game.patentTech.includes(u.id);}
function patentEligible(u){return !patentBought(u)&&(u.valueLevel===undefined||u.valueLevel===game.patentValueUpgrades);}
function applyPatent(u){game.patentsAvailable-=u.cost;if(u.valueLevel!==undefined)game.patentValueUpgrades++;else game.patentTech.push(u.id);}
function confirmPatentSpend(cost,count){return cost<=game.patentsAvailable*.5||confirm(`${count} upgrade(s) kosten ${compact(cost)} patenten (${Math.round(cost/game.patentsAvailable*100)}% van je beschikbare patenten).\n\nWeet je het zeker?`);}
function buyPatentTech(id){
 const u=ALL_PATENT_UPGRADES.find(u=>u.id===id);
 if(!u||!patentEligible(u)||game.patentsAvailable<u.cost||!confirmPatentSpend(u.cost,1))return;
 applyPatent(u);save();renderAll();notify(u.name+' permanent ontgrendeld!');
}
function bulkPatentQuote(){
 const original=game;game={...original,patentTech:[...original.patentTech]};
 const items=[];let total=0;
 try{for(const u of ALL_PATENT_UPGRADES){if(!patentEligible(u)||game.patentsAvailable<u.cost)continue;applyPatent(u);items.push(u);total+=u.cost;}return {items,total};}finally{game=original;}
}
function buyAllPatents(){const q=bulkPatentQuote();if(!q.items.length||!confirmPatentSpend(q.total,q.items.length))return;for(const u of q.items)applyPatent(u);save();renderAll();notify(`${q.items.length} patentupgrades gekocht!`);}
function renderPatentShop(){
 const remaining=ALL_PATENT_UPGRADES.filter(u=>!patentBought(u));const q=bulkPatentQuote();
 $('patentShop').innerHTML=`<button class="primary-button bulk-upgrade" id="buyAllPatents" type="button" ${q.items.length?'':'disabled'}>${q.items.length?`Koop alle beschikbare upgrades (${q.items.length}) · ${compact(q.total)} 📜`:'Geen betaalbare patentupgrades'}</button><p class="panel-hint">${ALL_PATENT_UPGRADES.length-remaining.length} / ${ALL_PATENT_UPGRADES.length} gekocht</p>`+remaining.map(u=>`<article class="catalog-card patent-tech"><span class="special-icon">${u.icon}</span><div class="catalog-info"><small>${u.name}</small><h3>${u.description}</h3><span>${patentEligible(u)?'Permanent':'Koop eerst het vorige patentwaardeniveau'} · ${compact(u.cost)} patenten</span></div><button class="upgrade-btn" type="button" data-patent-tech="${u.id}" ${patentEligible(u)&&game.patentsAvailable>=u.cost?'':'disabled'}>${compact(u.cost)} 📜</button></article>`).join('');
}
function defaultSave() {
  return {
    balance: 25,
    earned: 0,
    spent: 0,
    cycles: 0,
    runEarned: 0,
    patentsTotal: 0,
    patentsAvailable: 0,
    patentValueUpgrades: 0,
    patentTech:[],
    prestigeCount: 0,
    globalUpgrades:{profit:0,speed:0},
    catalogPurchased:[],
    machines: MACHINE_TYPES.map((_, i) => ({ level:i===0?1:0, manager:false, running:false, progress:0, profitUpgrades:0, speedUpgrades:0 })),
    updatedAt: now()
  };
}
function readSave() {
  try {
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || !Array.isArray(saved.machines) || saved.machines.length!==MACHINE_TYPES.length) return defaultSave();
    const clean=defaultSave();
    for(const field of ['balance','earned','spent','cycles','runEarned','patentsTotal','patentsAvailable','patentValueUpgrades','prestigeCount']) {
      if(Number.isFinite(saved[field]) && saved[field]>=0) clean[field]=saved[field];
    }
    // Saves from older versions had no prestige data, so use total earned as first-run earnings.
    if(!Object.hasOwn(saved,'runEarned'))clean.runEarned=clean.earned;
    clean.patentsTotal=Math.floor(clean.patentsTotal);
    clean.patentsAvailable=Math.min(clean.patentsTotal,Math.floor(clean.patentsAvailable));
    clean.patentValueUpgrades=Math.min(100,Math.floor(clean.patentValueUpgrades));
    clean.prestigeCount=Math.floor(clean.prestigeCount);
    for(const type of ['profit','speed']){
      const value=saved.globalUpgrades?.[type];
      if(Number.isSafeInteger(value)&&value>=0)clean.globalUpgrades[type]=Math.min(MAX_GLOBAL_UPGRADES,value);
    }
    clean.machines=saved.machines.map((machine,i)=>({
      level:Number.isSafeInteger(machine.level)&&machine.level>=0?machine.level:(i===0?1:0),
      manager:Boolean(machine.manager)&&Number(machine.level)>0,
      running:Boolean(machine.running)&&Number(machine.level)>0,
      progress:Number.isFinite(machine.progress)?Math.max(0,Math.min(.999999,machine.progress)):0,
      profitUpgrades:Number.isSafeInteger(machine.profitUpgrades)&&machine.profitUpgrades>=0?Math.min(100,machine.profitUpgrades):0,
      speedUpgrades:Number.isSafeInteger(machine.speedUpgrades)&&machine.speedUpgrades>=0?Math.min(100,machine.speedUpgrades):0
    }));
    clean.catalogPurchased=Array.isArray(saved.catalogPurchased)?[...new Set(saved.catalogPurchased.filter(id=>UPGRADE_BY_ID.has(id)))]:[];
    clean.patentTech=Array.isArray(saved.patentTech)?[...new Set(saved.patentTech.filter(id=>PATENT_SHOP.some(u=>u.id===id)))]:[];
    clean.updatedAt=Number.isFinite(saved.updatedAt) ? Math.min(saved.updatedAt,now()):now();
    return clean;
  } catch {return defaultSave();}
}
let game=readSave();
let buyMode='1';
let activeTab='machines';
let lastTick=now();
let toastTimer;
let lastRender=0;
let lastSave=0;
let hiddenSince=null;

// Every batch milestone doubles the output of that machine.
function multiplier(level) { return 2**MILESTONES.filter(n=>level>=n).length; }
function patentPercentage(){return 2+game.patentValueUpgrades;}
function patentMultiplier(){return 1+game.patentsTotal*patentPercentage()/100;}
function pendingPatents(){return Math.floor(Math.pow(game.runEarned/PATENT_EUROS,0.65));}
function payout(i){const m=game.machines[i],d=MACHINE_TYPES[i];return m.level*d.revenue*multiplier(m.level)*profitFactor(i)*globalFactor('profit')*patentMultiplier()*patentTechFactor('profit');}
function unitCost(i, level){return Math.ceil(MACHINE_TYPES[i].cost * (i===0?1:2.4) * Math.pow(1.185,level)*patentTechFactor('machineCost'));}
function purchaseQuote(i,requested){
  const current=game.machines[i].level;
  const nextMilestone=MILESTONES.find(n=>n>current);
  const maxCount=requested==='next'?(nextMilestone?nextMilestone-current:0):requested==='max'?10000:Number(requested);
  let count=0,total=0;
  for(let j=0;j<maxCount;j++){
    const price=unitCost(i,current+j);
    if(!Number.isFinite(price)||total+price>game.balance) break;
    total+=price;count++;
  }
  if(requested==='next'){
    let fullPrice=0;
    for(let j=0;j<maxCount;j++) fullPrice+=unitCost(i,current+j);
    // NEXT always buys the full batch for the next doubling milestone.
    return {count:count===maxCount?count:0,total:fullPrice,nextCost:unitCost(i,current),target:nextMilestone};
  }
  return {count,total,nextCost:unitCost(i,current),target:nextMilestone};
}
function incomeRate(){return game.machines.reduce((sum,m,i)=>sum+(m.manager?payout(i)/duration(i):0),0);}
function addMoney(amount,cycles){
  if(!amount||!Number.isFinite(amount))return;
  game.balance+=amount;game.earned+=amount;game.runEarned+=amount;game.cycles+=cycles;
}
function updateProduction(elapsedSeconds,offlineOnly=false){
  if(elapsedSeconds<=0)return 0;
  let totalEarned=0;
  for(let i=0;i<MACHINE_TYPES.length;i++){
    const m=game.machines[i], d=MACHINE_TYPES[i];
    if(!m.manager && offlineOnly)continue;
    if(!m.running && !m.manager)continue;
    if(m.level===0)continue;
    const cyclesElapsed=elapsedSeconds/duration(i);
    if(m.manager){
      const progress=m.progress+cyclesElapsed;
      const completed=Math.floor(progress+1e-9);
      m.progress=progress-completed;
      m.running=true;
      if(completed>0){const amount=completed*payout(i);addMoney(amount,completed);totalEarned+=amount;}
    }else{
      m.progress+=cyclesElapsed;
      if(m.progress>=1){const amount=payout(i);addMoney(amount,1);totalEarned+=amount;m.running=false;m.progress=0;}
    }
  }
  return totalEarned;
}
function save(){
  try{game.updatedAt=now();localStorage.setItem(STORAGE_KEY,JSON.stringify(game));$('saveIndicator').textContent='● Opgeslagen';lastSave=now();}
  catch{$('saveIndicator').textContent='● Opslaan niet mogelijk';}
}
function notify(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2200);}
function showOffline(amount,seconds){
  if(seconds<5||amount<=0)return;
  $('offlineAmount').textContent=`+ ${money(amount)}`;
  const h=Math.floor(seconds/3600),min=Math.floor(seconds%3600/60);
  $('offlineDuration').textContent=`${h?h+' uur en ':''}${min} minuten afwezig`;
  $('offlineLimitNote').textContent=seconds>=offlineCap()?`Maximaal ${offlineCap()/3600} uur offline opbrengst berekend`:`100% opbrengst · maximaal ${offlineCap()/3600} uur`;
  $('offlineModal').hidden=false;
  $('collectButton').focus();
}
function offlineCatchup(){
  const elapsed=Math.max(0,(now()-game.updatedAt)/1000);
  const allowed=Math.min(elapsed,offlineCap());
  const earned=updateProduction(allowed,true);
  game.updatedAt=now();lastTick=now();
  save();
  showOffline(earned,elapsed);
}
function tick(){
  if(document.hidden)return;
  const current=now();
  let delta=Math.max(0,(current-lastTick)/1000);
  lastTick=current;
  // Browsers may throttle timers. A time jump counts as offline time for managed machines.
  if(delta>8){const earned=updateProduction(Math.min(delta,offlineCap()),true);if(earned>0)showOffline(earned,delta);}
  else updateProduction(delta,false);
  if(current-lastRender>120){renderDynamic();lastRender=current;}
  if(current-lastSave>2000)save();
}
function buy(i){
  const quote=purchaseQuote(i,buyMode);
  if(!quote.count){notify(buyMode==='next'?'Niet genoeg geld om de volgende verdubbeling te bereiken.':'Niet genoeg geld voor deze upgrade.');return;}
  game.balance-=quote.total;game.spent+=quote.total;game.machines[i].level+=quote.count;
  save();renderAll();notify(`${MACHINE_TYPES[i].name}: +${quote.count} gekocht!`);
}
function start(i){
  const m=game.machines[i];
  if(!m.level||m.running||m.manager)return;
  m.running=true;m.progress=0;save();renderAll();
}
function managerPrice(i){return Math.max(1,Math.ceil(MACHINE_TYPES[i].managerCost*2.4*patentTechFactor('managerCost')));}
function hire(i){
  const m=game.machines[i],d=MACHINE_TYPES[i];
  if(!m.level||m.manager||game.balance<managerPrice(i)){notify('Deze manager kun je nog niet aannemen.');return;}
  game.balance-=managerPrice(i);game.spent+=managerPrice(i);m.manager=true;m.running=true;
  save();renderAll();notify(`${d.managerName} is aangenomen!`);
}
function buyCatalogUpgrade(id){
  const u=UPGRADE_BY_ID.get(id);
  if(!u||!canBuyUpgrade(u))return;
  if(!confirmUpgradeSpend(u.cost,game.balance,1))return;
  game.balance-=u.cost;game.spent+=u.cost;game.catalogPurchased.push(id);
  save();renderAll();notify(`${u.i===null?'Alle machines':MACHINE_TYPES[u.i].name}: upgrade gekocht!`);
}

function confirmUpgradeSpend(cost,balance,count){
  if(cost<=balance*.5)return true;
  return confirm(`${count===1?'Deze upgrade':count+' upgrades'} kost${count===1?'':'en'} ${money(cost)} (${Math.round(cost/balance*100)}% van je geld).\n\nWeet je zeker dat je wilt kopen?`);
}
function bulkUpgradeQuote(){
  // Simulate in price order so speed upgrades that become redundant are skipped.
  const original=game;
  game={...original,catalogPurchased:[...original.catalogPurchased]};
  const ids=[];let total=0;
  try{
    for(const u of UPGRADE_CATALOG){
      if(!canBuyUpgrade(u))continue;
      game.balance-=u.cost;total+=u.cost;game.catalogPurchased.push(u.id);ids.push(u.id);
    }
    return {ids,total};
  }finally{game=original;}
}
function buyAllUpgrades(){
  const q=bulkUpgradeQuote();
  if(!q.ids.length)return;
  if(!confirmUpgradeSpend(q.total,game.balance,q.ids.length))return;
  game.balance-=q.total;game.spent+=q.total;game.catalogPurchased.push(...q.ids);
  save();renderAll();notify(`${q.ids.length} upgrades gekocht!`);
}
function refreshBulkButton(){
  const b=$('buyAllUpgrades');if(!b)return;
  const q=bulkUpgradeQuote();b.disabled=!q.ids.length;
  b.textContent=q.ids.length?`Koop alle beschikbare upgrades (${q.ids.length}) · ${money(q.total)}`:'Geen betaalbare upgrades';
}
function milestoneProgress(level){
  const next=MILESTONES.find(v=>v>level);
  if(!next)return 100;
  const previous=MILESTONES.filter(v=>v<=level).at(-1)||0;
  return 100*(level-previous)/(next-previous);
}

function prestige(){
  const reward=pendingPatents();
  if(reward<1){notify('Verdien eerst minstens € 30 m in deze speelronde.');return;}
  const message=`Opnieuw beginnen voor ${compact(reward)} patent${reward===1?'':'en'}?\n\nJe verliest al je geld, machines, managers en normale upgrades. Je patenten en patentupgrades blijven bewaard.`;
  if(!confirm(message))return;
  const previous=game;
  game=defaultSave();
  game.patentsTotal=previous.patentsTotal+reward;
  game.patentsAvailable=previous.patentsAvailable+reward;
  game.patentValueUpgrades=previous.patentValueUpgrades;
  game.patentTech=[...previous.patentTech];
  game.balance+=patentTechSum('capital');
  game.prestigeCount=previous.prestigeCount+1;
  lastTick=now();
  save();renderAll();
  notify(`+${compact(reward)} patenten! Je nieuwe winstbonus is ×${compact(patentMultiplier())}.`);
}
function setupEvents(){
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{
    activeTab=b.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach(el=>{
      const selected=el.dataset.tab===activeTab;
      el.classList.toggle('active',selected);
      el.setAttribute(el.id==='tabStats'?'aria-expanded':'aria-selected',String(selected));
    });
    for(const tab of ['Machines','Managers','Upgrades','Patents','Stats']) $('panel'+tab).hidden=tab.toLowerCase()!==activeTab;
    renderAll();
    window.scrollTo(0,0);
  }));
  document.querySelectorAll('[data-buy]').forEach(b=>b.addEventListener('click',()=>{
    buyMode=b.dataset.buy;
    document.querySelectorAll('[data-buy]').forEach(el=>el.classList.toggle('selected',el.dataset.buy===buyMode));
    renderMachines();
  }));
  $('machines').addEventListener('click',event=>{
    const b=event.target.closest('button[data-action]');if(!b)return;
    const i=Number(b.dataset.index);
    if(b.dataset.action==='buy')buy(i);
    else if(b.dataset.action==='start')start(i);
  });
  $('managers').addEventListener('click',event=>{
    const b=event.target.closest('button[data-hire]');if(b)hire(Number(b.dataset.hire));
  });
  $('upgrades').addEventListener('click',event=>{
    if(event.target.closest('#buyAllUpgrades')){buyAllUpgrades();return;}
    const button=event.target.closest('button[data-catalog]');
    if(button)buyCatalogUpgrade(button.dataset.catalog);
    if(event.target.closest('button[data-more-upgrades]')){upgradeLimit+=40;renderUpgrades();}

  });
  $('prestigeButton').addEventListener('click',prestige);
  $('patentShop').addEventListener('click',event=>{if(event.target.closest('#buyAllPatents')){buyAllPatents();return;}const b=event.target.closest('button[data-patent-tech]');if(b)buyPatentTech(b.dataset.patentTech);});
  $('collectButton').addEventListener('click',()=>{$('offlineModal').hidden=true;});
  $('resetButton').addEventListener('click',()=>{
    if(!confirm('ALLES verwijderen, ook je patenten en prestige-upgrades? Dit is definitief.'))return;
    game=defaultSave();lastTick=now();save();renderAll();notify('Nieuw spel gestart.');
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){save();hiddenSince=now();}
    else{const elapsed=Math.max(0,(now()-game.updatedAt)/1000);const earned=updateProduction(Math.min(elapsed,offlineCap()),true);lastTick=now();save();renderAll();showOffline(earned,elapsed);hiddenSince=null;}
  });
  window.addEventListener('pagehide',save);
}
function renderMachines(){
  $('machines').innerHTML=MACHINE_TYPES.map((d,i)=>{
    const m=game.machines[i],q=purchaseQuote(i,buyMode);
    const next=MILESTONES.find(v=>v>m.level);
    const buttonText=buyMode==='max' ? `KOOP MAX ${q.count?`(x${q.count})`:''}` : buyMode==='next' ? (next?`KOOP NEXT (x${next-m.level} → lvl ${next})`:'ALLE MIJLPALEN BEHAALD') : `KOOP x${buyMode}`;
    const price=buyMode==='next' && !next ? '—' : money(buyMode==='next'?q.total:(q.count?q.total:q.nextCost));
    return `<article class="machine-card ${m.level===0?'locked':''}">
      <div class="machine-top"><div class="milestone-ring" style="--ring-progress:${milestoneProgress(m.level)}%" role="img" aria-label="${Math.round(milestoneProgress(m.level))}% naar de volgende levelbonus" title="${next?`Level ${m.level} / ${next}`:'Alle mijlpalen behaald'}"><div class="machine-icon" aria-hidden="true">${d.icon}</div></div>
      <div class="machine-info"><h3>${d.name}</h3><div class="machine-sub">Level ${compact(m.level)} · ${duration(i).toLocaleString('nl-NL',{maximumFractionDigits:2})} sec/cyclus</div></div>
      <div class="machine-value"><strong>${money(payout(i))}</strong><small>per cyclus</small></div></div>
      <div class="progress-track" role="progressbar" aria-label="Voortgang ${d.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(m.progress*100)}"><div id="progress${i}" class="progress-fill" style="width:${m.progress*100}%"></div></div>
      <div class="machine-actions"><button data-action="start" data-index="${i}" type="button" class="start-btn ${m.manager?'auto':''}" ${!m.level||m.running||m.manager?'disabled':''}>${m.manager?'✓ AUTOMATISCH':m.running?'⏳ BEZIG...':'▶ START PRODUCTIE'}</button>
      <button data-action="buy" data-index="${i}" type="button" class="upgrade-btn" ${!q.count?'disabled':''}>${buttonText} · ${price}</button></div>
      <div class="milestones">${next?`Volgende ×2 bij level <b>${next}</b>`:'✓ Alle mijlpalen behaald'}</div>
    </article>`;
  }).join('');
}
let upgradeLimit=40;
function renderUpgrades(){
  const remaining=UPGRADE_CATALOG.filter(u=>!isBought(u)&&useful(u));
  const purchased=UPGRADE_CATALOG.filter(isBought).length;
  $('upgrades').innerHTML=`<button id="buyAllUpgrades" class="primary-button bulk-upgrade" type="button">Koop alle beschikbare upgrades</button><div class="catalog-summary">${purchased} / ${UPGRADE_CATALOG.length} upgrades gekocht · van goedkoop naar duur</div>`+remaining.slice(0,upgradeLimit).map(u=>{
    const global=u.i===null,d=global?null:MACHINE_TYPES[u.i];
    const locked=!global&&!game.machines[u.i].level;
    const title=u.type==='profit'?`×${u.step} winst`:`${Math.round((1-u.step)*100)}% kortere productietijd`;
    return `<article class="catalog-card ${global?'catalog-global':''}"><span class="special-icon">${global?'🌍':d.icon}</span><div class="catalog-info"><small>#${u.number} · ${global?'Alle machines':d.name}</small><h3>${title}</h3><span>${locked?'🔒 Koop eerst deze machine':global?'Bonus voor alle machines':'Permanente bonus in deze ronde'}</span></div><button class="upgrade-btn" type="button" data-catalog="${u.id}" ${canBuyUpgrade(u)?'':'disabled'}>${money(u.cost)}</button></article>`;
  }).join('')+(remaining.length>upgradeLimit?'<button class="primary-button" data-more-upgrades type="button">Toon meer upgrades</button>':'');
  refreshBulkButton();
}
function refreshUpgradeButtons(){
  refreshBulkButton();
  $('upgrades').querySelectorAll('[data-catalog]').forEach(b=>{const u=UPGRADE_BY_ID.get(b.dataset.catalog);b.disabled=!canBuyUpgrade(u);});
}

function renderManagers(){
  $('managers').innerHTML=MACHINE_TYPES.map((d,i)=>{
    const m=game.machines[i];
    return `<article class="manager-card"><div class="manager-avatar" aria-hidden="true">👷</div><div class="manager-info"><h3>${d.managerName}</h3><p>Automatiseert de ${d.name.toLowerCase()}. ${m.manager?'Verdient ook offline geld.':'Start iedere cyclus automatisch opnieuw.'}</p></div><button data-hire="${i}" type="button" class="manager-buy ${m.manager?'hired':''}" ${m.manager||m.level===0||game.balance<managerPrice(i)?'disabled':''}>${m.manager?'✓ AANGENOMEN':money(managerPrice(i))}</button></article>`;
  }).join('');
}
function renderDynamic(){
  $('offlineCap').textContent=(offlineCap()/3600)+' uur';
  $('stickyCash').textContent=money(game.balance);
  $('stickyIncome').textContent=money(incomeRate())+' / sec';
  $('ownedCount').textContent=compact(game.machines.reduce((a,m)=>a+m.level,0));
  $('managerCount').textContent=`${game.machines.filter(m=>m.manager).length} / ${MACHINE_TYPES.length}`;
  $('statEarned').textContent=money(game.earned);
  $('patentCount').textContent=compact(game.patentsTotal);
  $('patentAvailable').textContent=compact(game.patentsAvailable);
  $('patentBonus').textContent='+'+compact((patentMultiplier()-1)*100)+'%';
  $('patentPer').textContent='+'+patentPercentage()+'%';
  $('patentPending').textContent=compact(pendingPatents());
  $('patentRunEarned').textContent=money(game.runEarned);
  $('patentPrestiges').textContent=compact(game.prestigeCount);
  $('prestigeButton').disabled=pendingPatents()<1;
  $('patentProgress').style.width=Math.max(0,Math.min(100,100*(game.runEarned-PATENT_EUROS*pendingPatents()**(1/0.65))/(PATENT_EUROS*((pendingPatents()+1)**(1/0.65)-pendingPatents()**(1/0.65)))))+'%';
  $('statSpent').textContent=money(game.spent);
  $('statCycles').textContent=compact(game.cycles);
  $('statRate').textContent=money(incomeRate())+' / sec';
  if(activeTab==='machines'){
    for(let i=0;i<MACHINE_TYPES.length;i++){
      const progress=$('progress'+i);
      if(progress){progress.style.width=(game.machines[i].progress*100)+'%';progress.parentElement.setAttribute('aria-valuenow',String(Math.round(game.machines[i].progress*100)));}
    }
    // Costs / affordance are refreshed at a lower cadence, avoiding DOM churn each frame.
    if(now()-lastMachineRender>600){renderMachines();lastMachineRender=now();}
  }
  if(activeTab==='upgrades' && now()-lastUpgradeRender>900){refreshUpgradeButtons();lastUpgradeRender=now();}
  if(activeTab==='managers' && now()-lastManagerRender>900){renderManagers();lastManagerRender=now();}
}
let lastMachineRender=0,lastManagerRender=0,lastUpgradeRender=0;
function renderAll(){renderPatentShop();renderMachines();renderManagers();renderUpgrades();renderDynamic();lastMachineRender=now();lastManagerRender=now();lastUpgradeRender=now();}
setupEvents();
offlineCatchup();
renderAll();
setInterval(tick,100);
