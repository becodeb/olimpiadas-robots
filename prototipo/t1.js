const C=require('../public/core.js');
const all=[...C.RIVALS];
const E=all.map(r=>C.rivalEntry(r));
for(let i=0;i<4;i++)for(let j=0;j<4;j++){ if(i===j)continue;
 const m=C.runDuel(E[i],E[j]);
 console.log(all[i].name.padEnd(8),'vs',all[j].name.padEnd(8),'->',m.winner===0?all[i].name:m.winner===1?all[j].name:'empate', m.rounds.map(r=>`${r.winner}/${r.cause}/${r.t.toFixed(1)}`).join(' '));
}
for(const r of all){const m=C.trainModel(r.examples,r.spec.sensores);console.log(r.name,JSON.stringify(C.personality(m,r.spec.herramienta)), C.specStats(r.spec));}
