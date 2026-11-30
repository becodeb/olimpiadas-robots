const C=require('../public/core.js');
const [a,b]=process.argv.slice(2).map(n=>C.RIVALS.find(r=>r.id===n));
const m=new C.Match(C.rivalEntry(a),C.rivalEntry(b));
let last=-1;
while(!m.roundOver){m.step(1/60); const k=Math.floor(m.t*2); if(k!==last){last=k;const [A,B]=m.bots;console.log(m.t.toFixed(1),`A(${A.x.toFixed(0)},${A.y.toFixed(0)}) ${A.action} ${A.conf.toFixed(2)} f${A.fuerza}`,`B(${B.x.toFixed(0)},${B.y.toFixed(0)}) ${B.action} ${B.conf.toFixed(2)} f${B.fuerza}`, 'd',Math.hypot(A.x-B.x,A.y-B.y).toFixed(0));}}
console.log(m.result, m.events.filter(e=>e.type!=='grind').map(e=>e.type+':'+e.who+'@'+e.t.toFixed(1)).join(' '));
