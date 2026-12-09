const React = require('react');
const RDS = require('react-dom/server');
const l = require('lucide-react');

// Sample a path's points (absolute conversion), enough for an ink bbox.
function pathPoints(d) {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) || [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = null;
  const pts = [];
  const num = () => parseFloat(toks[i++]);
  const isCmd = (t) => /^[a-zA-Z]$/.test(t);
  while (i < toks.length) {
    if (isCmd(toks[i])) cmd = toks[i++];
    else if (cmd === 'M') { /* implicit lineto */ }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'M') { const a = num(), b = num(); x = rel ? x + a : a; y = rel ? y + b : b; sx = x; sy = y; pts.push([x, y]); cmd = rel ? 'l' : 'L'; }
    else if (C === 'L') { const a = num(), b = num(); x = rel ? x + a : a; y = rel ? y + b : b; pts.push([x, y]); }
    else if (C === 'H') { const a = num(); x = rel ? x + a : a; pts.push([x, y]); }
    else if (C === 'V') { const a = num(); y = rel ? y + a : a; pts.push([x, y]); }
    else if (C === 'C') { const a1=num(),b1=num(),a2=num(),b2=num(),a=num(),b=num();
      const x1=rel?x+a1:a1,y1=rel?y+b1:b1,x2=rel?x+a2:a2,y2=rel?y+b2:b2,x3=rel?x+a:a,y3=rel?y+b:b;
      for(let t=0;t<=1;t+=0.05){const u=1-t;pts.push([u*u*u*x+u*u*3*t*x1+u*3*t*t*x2+t*t*t*x3,u*u*u*y+u*u*3*t*y1+u*3*t*t*y2+t*t*t*y3]);}
      x=x3;y=y3; }
    else if (C === 'S' || C === 'Q') { const a1=num(),b1=num(),a=num(),b=num();
      const x1=rel?x+a1:a1,y1=rel?y+b1:b1,x2=rel?x+a:a,y2=rel?y+b:b;
      for(let t=0;t<=1;t+=0.05){const u=1-t;pts.push([u*u*x+2*u*t*x1+t*t*x2,u*u*y+2*u*t*y1+t*t*y2]);}
      x=x2;y=y2; }
    else if (C === 'A') { const rx=num(),ry=num(),rot=num(),laf=num(),swf=num(),a=num(),b=num();
      const ex=rel?x+a:a, ey=rel?y+b:b;
      for(let t=0;t<=1;t+=0.05) pts.push([x+(ex-x)*t, y+(ey-y)*t]); // crude chord; arc bulges beyond
      // approximate bulge by also sampling a circle of rx around the chord midpoint
      const mx=(x+ex)/2, my=(y+ey)/2;
      for(let a2=0;a2<Math.PI*2;a2+=0.2) pts.push([mx+rx*Math.cos(a2), my+ry*Math.sin(a2)]);
      x=ex;y=ey; }
    else if (C === 'Z') { x = sx; y = sy; }
    else { i++; }
  }
  return pts;
}

function bbox(svg) {
  let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
  const add=(x,y)=>{if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;};
  for (const m of svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)) for (const [x,y] of pathPoints(m[1])) add(x,y);
  for (const m of svg.matchAll(/<circle[^>]*cx="([^"]+)"[^>]*cy="([^"]+)"[^>]*r="([^"]+)"/g)) {
    const cx=+m[1],cy=+m[2],r=+m[3]; add(cx-r,cy-r); add(cx+r,cy+r);
  }
  for (const m of svg.matchAll(/<rect[^>]*>/g)) {
    const g=(k)=>{const r=m[0].match(new RegExp(k+'="([^"]+)"'));return r?+r[1]:0;};
    const x=g('x'),y=g('y'),w=g('width'),h=g('height'); add(x,y); add(x+w,y+h);
  }
  return {minX,minY,maxX,maxY};
}

const names = ['Terminal','GitBranch','FolderTree','FileText','Gauge','Server','Puzzle'];
console.log('icon         ink bbox (viewBox 24)      centre      off-centre   ink w x h');
console.log('----------------------------------------------------------------------');
for (const n of names) {
  const svg = RDS.renderToStaticMarkup(React.createElement(l[n], { width: 24, height: 24 }));
  const b = bbox(svg);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const dx = cx - 12, dy = cy - 12;
  console.log(
    n.padEnd(12),
    `x ${b.minX.toFixed(1).padStart(5)}..${b.maxX.toFixed(1).padEnd(5)} y ${b.minY.toFixed(1).padStart(5)}..${b.maxY.toFixed(1).padEnd(5)}`,
    `(${cx.toFixed(1)}, ${cy.toFixed(1)})`.padEnd(12),
    `dx ${dx>=0?'+':''}${dx.toFixed(1)} dy ${dy>=0?'+':''}${dy.toFixed(1)}`.padEnd(14),
    `${(b.maxX-b.minX).toFixed(1)} x ${(b.maxY-b.minY).toFixed(1)}`
  );
}
