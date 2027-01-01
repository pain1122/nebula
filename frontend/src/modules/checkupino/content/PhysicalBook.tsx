import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { AnnotationMode } from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { adjacentSpread, bookSpread, foldGeometry, turnSide } from "./bookGeometry";
import type { BookDirection, BookPoint, BookSide } from "./bookGeometry";
import "./PhysicalBook.css";

interface Props {
  pdf: PDFDocumentProxy;
  page: number;
  zoom: number;
  direction: BookDirection;
  label: string;
  onPosition: (page:number) => void;
}
export interface PhysicalBookHandle { turn: (delta:-1|1) => void; }
type Turning={target:number;side:BookSide;corner:BookPoint;tip:BookPoint;width:number;height:number;pointer?:number};

function usePdfLeaves(pdf:PDFDocumentProxy, required:number[], zoom:number){
  const cache=useRef(new Map<number,string>());
  const [images,setImages]=useState<Record<number,string>>({});
  const key=required.join(",");
  useEffect(()=>{
    cache.current=new Map();
    setImages({});
    const owned=cache.current;
    return ()=>{ for(const url of owned.values()) URL.revokeObjectURL(url); owned.clear(); };
  },[pdf,zoom]);
  useEffect(()=>{
    let stopped=false; let task:RenderTask|undefined;
    const owned=cache.current;
    for(const [number,url] of owned) if(!required.includes(number)){URL.revokeObjectURL(url);owned.delete(number);}
    setImages(Object.fromEntries(owned));
    void (async()=>{
      for(const number of required){
        if(stopped)return;if(owned.has(number))continue;
        try{
          const handle=await pdf.getPage(number); if(stopped)return;
          const original=handle.getViewport({scale:1});
          const scale=Math.min(1600* Math.min(zoom,1.5)/Math.max(original.width,original.height),3);
          const viewport=handle.getViewport({scale});
          const canvas=document.createElement("canvas");
          canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
          task=handle.render({canvas,viewport,annotationMode:AnnotationMode.DISABLE});
          await task.promise; task=undefined;
          if(stopped)return;
          const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
          canvas.width=0; canvas.height=0;
          if(stopped)return;
          if(!blob)continue;
          const url=URL.createObjectURL(blob); owned.set(number,url);setImages(Object.fromEntries(owned));
        }catch{if(stopped)return;}
      }
    })();
    return ()=>{stopped=true;task?.cancel();};
  },[pdf,zoom,key]);
  return images;
}
function Leaf({number,images,label,mirror=false}: {number:number|null;images:Record<number,string>;label:string;mirror?:boolean}){
  if(number===null)return <div className="physical-book-blank" aria-hidden="true"/>;
  return <div className={"physical-book-paper"+(mirror?" physical-book-paper-mirror":"")} data-pdf-page={number} aria-busy={!images[number]}>
    {images[number] ? <img draggable={false} src={images[number]} alt={label+" "+number}/> : <div className="physical-book-placeholder" aria-hidden="true"/>}
    <span className="physical-book-number">{number}</span>
  </div>;
}

const PhysicalBook=forwardRef<PhysicalBookHandle,Props>(function PhysicalBook({pdf,page,zoom,direction,label,onPosition},ref){
  const stage=useRef<HTMLDivElement>(null);
  const book=useRef<HTMLDivElement>(null);
  const [available,setAvailable]=useState(760);
  const [ratio,setRatio]=useState(1.414);
  const [turn,setTurn]=useState<Turning|null>(null);
  const active=useRef<Turning|null>(null);
  const frame=useRef<number|null>(null);
  const onPositionRef=useRef(onPosition);onPositionRef.current=onPosition;
  const total=pdf.numPages;
  const current=bookSpread(page,total,direction);
  const before=adjacentSpread(page,total,-1),after=adjacentSpread(page,total,1);
  const needed=useMemo(()=>{
    const list=[page,after,before].flatMap(n=>Object.values(bookSpread(n,total,direction))).filter((n):n is number=>n!==null);
    return Array.from(new Set(list));
  },[page,after,before,total,direction]);
  const images=usePdfLeaves(pdf,needed,zoom);
  useEffect(()=>{
    const node=stage.current;if(!node)return;
    const resize=()=>setAvailable(node.clientWidth);
    resize(); const observer=new ResizeObserver(resize);observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    let stopped=false;
    void pdf.getPage(1).then(p=>{const v=p.getViewport({scale:1});if(!stopped)setRatio(Math.max(.55,Math.min(2.2,v.height/v.width)));}).catch(()=>undefined);
    return ()=>{stopped=true;};
  },[pdf]);
  const pageWidth=Math.max(140,Math.min(430,(available-42)/2,(Math.max(460,window.innerHeight-330))/ratio))*zoom;
  const pageHeight=pageWidth*ratio;
  const update=(value:Turning|null)=>{active.current=value;setTurn(value);};
  useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
  const makeTurn=(delta:-1|1,top:boolean,pointer?:number):Turning|null=>{
    if(active.current)return null;
    const target=adjacentSpread(page,total,delta);if(target===page)return null;
    const side=turnSide(direction,delta);
    if(current[side]===null)return null;
    const width=book.current?book.current.clientWidth/2:pageWidth;
    const height=book.current?book.current.clientHeight:pageHeight;
    const corner={x:side==="right"?width:0,y:top?0:height};
    return {target,side,width,height,corner,tip:{...corner},pointer};
  };
  const settle=(initial:Turning,complete:boolean)=>{
    if(frame.current!==null)cancelAnimationFrame(frame.current);
    const target=complete?{x:initial.side==="right"?-initial.width:initial.width*2,y:initial.corner.y}:initial.corner;
    const start=performance.now();
    const duration=window.matchMedia("(prefers-reduced-motion: reduce)").matches?1:460;
    const tick=(now:number)=>{
      const progress=Math.min(1,(now-start)/duration);
      const eased=1-Math.pow(1-progress,3);
      if(progress>=1){frame.current=null;if(complete)onPositionRef.current(initial.target);update(null);return;}
      update({...initial,pointer:undefined,tip:{x:initial.tip.x+(target.x-initial.tip.x)*eased,y:initial.tip.y+(target.y-initial.tip.y)*eased}});
      frame.current=requestAnimationFrame(tick);
    };
    frame.current=requestAnimationFrame(tick);
  };
  const automatic=(delta:-1|1)=>{
    if(active.current)return;
    const next=makeTurn(delta,false);if(!next)return;
    // A diagonal start gives the leaf a visible lifting corner before it settles onto the opposite stack.
    next.tip={x:next.corner.x+(next.side==="right"?-1:1)*next.width*.035,y:next.corner.y-next.height*.035};
    update(next); settle(next,true);
  };
  useImperativeHandle(ref,()=>({turn:automatic}));
  const point=(e:PointerEvent<HTMLDivElement>,state:Turning):BookPoint=>{
    const rect=book.current!.getBoundingClientRect();
    const left=state.side==="right"?rect.left+state.width:rect.left;
    return {x:Math.max(-state.width,Math.min(2*state.width,e.clientX-left)),y:Math.max(0,Math.min(state.height,e.clientY-rect.top))};
  };
  const onDown=(e:PointerEvent<HTMLDivElement>)=>{
    if(e.button!==0||active.current||!book.current)return;
    const rect=book.current.getBoundingClientRect(),width=rect.width/2;
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const side:BookSide=x<width?"left":"right";
    // Only the outside edge is draggable; the center of the printed page is not a navigation target.
    if(side==="left"?x>width*.32:x<width*1.68)return;
    const delta=turnSide(direction,1)===side?1:-1;
    const initial=makeTurn(delta,y<rect.height/2,e.pointerId);if(!initial)return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    initial.tip=point(e,initial);update(initial);
  };
  const onMove=(e:PointerEvent<HTMLDivElement>)=>{
    const initial=active.current;if(!initial||initial.pointer!==e.pointerId)return;
    e.preventDefault();update({...initial,tip:point(e,initial)});
  };
  const onUp=(e:PointerEvent<HTMLDivElement>)=>{
    const initial=active.current;if(!initial||initial.pointer!==e.pointerId)return;
    const tip=point(e,initial);
    const travel=initial.side==="right"?initial.corner.x-tip.x:tip.x-initial.corner.x;
    const complete=travel>initial.width*.48||Math.hypot(initial.tip.x-tip.x,initial.tip.y-tip.y)<5&&travel<initial.width*.12;
    if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
    const settled={...initial,tip,pointer:undefined};update(settled);settle(settled,complete);
  };
  const onCancel=()=>{const initial=active.current;if(initial?.pointer!==undefined){const canceled={...initial,pointer:undefined};update(canceled);settle(canceled,false);}};
  const target=turn?bookSpread(turn.target,total,direction):null;
  const other=turn?.side==="left"?"right":"left";
  const geometry=turn?foldGeometry(turn.width,turn.height,turn.corner,turn.tip):null;
  const visible=(side:BookSide)=>turn?.side===side&&target?target[side]:current[side];
  return <div className="physical-book-stage" ref={stage} dir="ltr">
    <div className="physical-book-desk">
      <div className="physical-book" ref={book}
        data-book-page={page} data-turning={String(Boolean(turn))}
        style={{width:pageWidth*2,height:pageHeight} as CSSProperties}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}>
        {(["left","right"] as const).map(side=><div key={side} className={"physical-book-slot "+side} data-has-paper={visible(side)!==null}>
          <div className="physical-book-stack"/>
          <Leaf number={visible(side)} images={images} label={label}/>
        </div>)}
        {(current.left!==null&&current.right!==null)&&<div className="physical-book-spine" aria-hidden="true"/>}
        {turn&&geometry&&target&&<>
          <div className={"physical-book-turn-front "+turn.side} style={{clipPath:geometry.front,transformOrigin:"0 0"}}>
            <Leaf number={current[turn.side]} images={images} label={label}/>
          </div>
          <div className={"physical-book-turn-back "+turn.side} style={{clipPath:geometry.back,transform:geometry.matrix,transformOrigin:"0 0"}}>
            <Leaf number={target[other]} images={images} label={label} mirror/>
            <div className="physical-book-fold-light" style={{background:"linear-gradient("+geometry.shadowAngle+"deg,#fff1 10%,#0002 70%,#0006 100%)"}}/>
          </div>
        </>}
        {!turn&&(["left","right"] as const).map(side=>{
          const delta=turnSide(direction,1)===side?1:-1;
          return current[side]!==null&&adjacentSpread(page,total,delta)!==page?<div key={side} className={"physical-book-corner "+side} aria-hidden="true"/>:null;
        })}
      </div>
    </div>
  </div>;
});
export default PhysicalBook;