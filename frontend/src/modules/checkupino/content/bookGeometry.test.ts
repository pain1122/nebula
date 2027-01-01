import {describe,expect,it} from "vitest";
import {adjacentSpread,bookSpread,foldGeometry,turnSide} from "./bookGeometry";
describe("physical book spreads and fold geometry",()=>{
  it("keeps the first page a cover and follows the original PDF reading order",()=>{
    expect(bookSpread(1,6,"ltr")).toEqual({left:null,right:1});
    expect(bookSpread(2,6,"rtl")).toEqual({left:3,right:2});
    expect(bookSpread(6,6,"rtl")).toEqual({left:null,right:6});
    expect(adjacentSpread(1,6,1)).toBe(2); expect(adjacentSpread(6,6,1)).toBe(6);
    expect(adjacentSpread(2,6,-1)).toBe(1); expect(turnSide("rtl",1)).toBe("left");
  });
  it("reflects a dragged corner exactly onto its tip and clips both sides",()=>{
    const c={x:300,y:400},p={x:140,y:330};
    const fold=foldGeometry(300,400,c,p);
    const [a,b,k,d,e,f]=fold.matrix.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(a*c.x+k*c.y+e).toBeCloseTo(p.x,3);
    expect(b*c.x+d*c.y+f).toBeCloseTo(p.y,3);
    expect(fold.front).toContain("%"); expect(fold.back).not.toBe("polygon(0 0,0 0,0 0)");
  });
  it("turns a full leaf about its spine without changing page scale",()=>{
    const geometry=foldGeometry(300,400,{x:300,y:0},{x:-300,y:0});
    expect(geometry.matrix).toBe("matrix(-1,0,0,1,0,0)");
    expect(foldGeometry(300,400,{x:300,y:0},{x:300,y:0}).matrix).toBe("matrix(1,0,0,1,0,0)");
  });
});