export type BookPoint = { x: number; y: number };
export type BookSide = "left" | "right";
export type BookDirection = "ltr" | "rtl";
export type BookSpread = { left: number | null; right: number | null };

export function bookSpread(page: number, total: number, direction: BookDirection): BookSpread {
  const logical = page <= 1 ? { left: null, right: 1 } : {
    left: page, right: page + 1 <= total ? page + 1 : null,
  };
  return direction === "ltr" ? logical : { left: logical.right, right: logical.left };
}
export function adjacentSpread(page: number, total: number, delta: -1 | 1): number {
  if (delta < 0) return page <= 2 ? 1 : page - 2;
  if (page === 1) return total > 1 ? 2 : 1;
  return page + 2 <= total ? page + 2 : page;
}
export function turnSide(direction: BookDirection, delta: -1 | 1): BookSide {
  return (direction === "ltr") === (delta === 1) ? "right" : "left";
}

function halfPlane(poly: BookPoint[], signed: (p: BookPoint) => number, positive: boolean) {
  const result: BookPoint[] = [];
  for (let i=0; i<poly.length; i++) {
    const a=poly[i], b=poly[(i+1)%poly.length];
    const da=signed(a), db=signed(b);
    const insideA=positive ? da >= -1e-8 : da <= 1e-8;
    const insideB=positive ? db >= -1e-8 : db <= 1e-8;
    if (insideA) result.push(a);
    if (insideA !== insideB) {
      const t=da/(da-db);
      result.push({ x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t });
    }
  }
  return result;
}
const cssPolygon = (poly: BookPoint[], w:number,h:number) =>
  poly.length < 3 ? "polygon(0 0,0 0,0 0)" :
    "polygon(" + poly.map(p => (p.x/w*100).toFixed(4)+"% "+(p.y/h*100).toFixed(4)+"%").join(",")+")";

export function foldGeometry(w:number,h:number,corner:BookPoint,tip:BookPoint) {
  const dx=corner.x-tip.x, dy=corner.y-tip.y, length=Math.hypot(dx,dy);
  const rect=[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
  if(length < .001) return { front:cssPolygon(rect,w,h), back:"polygon(0 0,0 0,0 0)", matrix:"matrix(1,0,0,1,0,0)", shadowAngle:0 };
  const nx=dx/length,ny=dy/length,mx=(corner.x+tip.x)/2,my=(corner.y+tip.y)/2;
  const signed=(p:BookPoint)=>(p.x-mx)*nx+(p.y-my)*ny;
  const a=1-2*nx*nx,b=-2*nx*ny,d=1-2*ny*ny;
  const t=2*(nx*mx+ny*my);
  return {
    front:cssPolygon(halfPlane(rect,signed,false),w,h),
    back:cssPolygon(halfPlane(rect,signed,true),w,h),
    matrix:"matrix("+[a,b,b,d,t*nx,t*ny].map(x=>Number(x.toFixed(7))).join(",")+")",
    shadowAngle:Math.atan2(ny,nx)*180/Math.PI+90,
  };
}