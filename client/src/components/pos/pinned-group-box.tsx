import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useLiveQuery} from 'dexie-react-hooks';
import {BookOpen,ChevronDown,ChevronUp} from 'lucide-react';
import {useAuth} from '@/lib/auth-context';
import {db} from '@/lib/db';
import {useServerTime} from '@/hooks/use-server-time';
import {localDay} from '@shared/finance';
import {salesRange,posSummary,mergeSales,filterSalesByCategory,type SalesPeriod} from '@shared/pos-report';
import {useProducts} from '@/lib/product-context';

// Permanent per-branch box. Shown ONLY for the Kitoblar Olami branch; every
// other tenant never renders it. The group is found by name (any category
// containing "abdurayimov"), so spelling like "U.Abdurayimov" / "U. Abdurayimov" both work.
const BOX_TENANT_SLUG='kitoblar-olami';
const isGroup=(name:unknown)=>String(name||'').toLowerCase().replace(/[^a-z]/g,'').includes('abdurayimov');
const money=(n:number)=>n.toLocaleString('uz-UZ',{maximumFractionDigits:2});
const PERIODS:{id:SalesPeriod;label:string}[]=[{id:'today',label:'Bugun'},{id:'week',label:'Hafta'},{id:'month',label:'Oy'}];

export function PinnedGroupBox(){
  const {tenant,token}=useAuth();
  if(tenant?.slug!==BOX_TENANT_SLUG)return null;
  return <Box tenantId={tenant.id} token={token}/>;
}

function Box({tenantId,token}:{tenantId:string;token:string|null}){
  const now=useServerTime(30000),{products}=useProducts();
  const [period,setPeriod]=useState<SalesPeriod>('today'),[open,setOpen]=useState(false);
  const today=localDay(new Date(now));
  const category=[...new Set(products.map((p:any)=>p.category))].find(isGroup)as string|undefined;
  const range=salesRange(period,today,today.slice(0,7),today,new Date(now));
  const query=useQuery<any>({queryKey:['pinned-group-report',tenantId,range.from,range.to],enabled:!!token,
    queryFn:async({signal})=>{
      const r=await fetch(`/api/pos/report?${new URLSearchParams({from:range.from,to:range.to})}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal});
      if(!r.ok)throw new Error('Serverdan hisobot olinmadi');return r.json();
    },staleTime:10000,refetchInterval:30000,refetchOnWindowFocus:true});
  const cached=useLiveQuery(()=>db.transactions.filter(t=>t.tenantId===tenantId).toArray(),[tenantId])||[];
  const all=mergeSales(query.data?.transactions||cached,cached,tenantId,range.from,range.to);
  const rows=category?filterSalesByCategory(all,category):[];
  const s=posSummary(rows);
  const mine=category?products.filter((p:any)=>p.category===category):[];
  const stock=mine.reduce((n:number,p:any)=>n+(Number(p.stock)||0),0);
  const low=mine.filter((p:any)=>Number(p.stock)>0&&Number(p.stock)<=3).length,out=mine.filter((p:any)=>Number(p.stock)<=0).length;
  const sold=Object.values(s.units).reduce((a:number,b:any)=>a+Number(b),0);
  const sold_by:Record<string,number>={};for(const p of s.products)sold_by[p.productId]=(sold_by[p.productId]||0)+p.quantity;
  const known=query.isSuccess||cached.length>0;
  return <section className="mb-4 rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-3 md:p-4" aria-label="U. Abdurayimov qo‘llanmalari" data-testid="pinned-group-box">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white"><BookOpen className="h-5 w-5"/></span>
        <div><h3 className="text-sm font-bold text-slate-900">U. Abdurayimov qo‘llanmalari</h3><p className="text-[11px] text-slate-500">{category?`${mine.length} xil mahsulot · ${range.label}`:'Guruh topilmadi (kategoriya nomida «Abdurayimov» bo‘lsin)'}</p></div></div>
      <div className="inline-flex rounded-lg bg-white p-1 shadow-sm ring-1 ring-slate-200" role="tablist">{PERIODS.map(p=><button key={p.id} role="tab" aria-selected={period===p.id} onClick={()=>setPeriod(p.id)} className={`rounded-md px-3 py-1 text-xs font-medium transition ${period===p.id?'bg-indigo-600 text-white':'text-slate-600 hover:bg-slate-100'}`}>{p.label}</button>)}</div>
    </div>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
      {[['Sotildi',!known?'…':`${money(sold)} dona`],['Savdo',!known?'…':`${money(s.revenue)} so‘m`],['Foyda',!known?'…':`${money(s.grossProfit)} so‘m`],['Cheklar',!known?'…':String(s.receiptCount)],['Omborda qoldi',`${money(stock)} dona`]].map(([k,v])=><div key={k} className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200"><p className="text-[11px] text-slate-500">{k}</p><p className="mt-0.5 break-words text-sm font-bold tabular-nums text-slate-900 md:text-base">{v}</p></div>)}
    </div>
    {(low>0||out>0)&&<p className="mt-2 text-[11px] text-amber-700">Kam qolgan: {low} ta · Tugagan: {out} ta</p>}
    {category&&<button onClick={()=>setOpen(o=>!o)} className="mt-2 flex items-center gap-1 text-xs font-medium text-indigo-700">{open?<ChevronUp className="h-4 w-4"/>:<ChevronDown className="h-4 w-4"/>}Har bir qo‘llanma bo‘yicha</button>}
    {open&&<div className="mt-2 max-h-72 overflow-auto rounded-xl bg-white ring-1 ring-slate-200"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-2">Qo‘llanma</th><th className="p-2 text-right">Sotildi</th><th className="p-2 text-right">Qoldi</th></tr></thead><tbody>{[...mine].sort((a:any,b:any)=>(sold_by[b.id]||0)-(sold_by[a.id]||0)||String(a.name).localeCompare(String(b.name),'uz')).map((p:any)=><tr key={p.id} className="border-t"><td className="p-2">{p.name}</td><td className="p-2 text-right tabular-nums">{money(sold_by[p.id]||0)}</td><td className={`p-2 text-right tabular-nums ${Number(p.stock)<=0?'text-red-600':Number(p.stock)<=3?'text-amber-700':''}`}>{money(Number(p.stock)||0)}</td></tr>)}</tbody></table></div>}
  </section>;
}
