import React, { useState, useEffect, Suspense, lazy } from 'react';
import { LayoutDashboard, MessageSquare, ChartNoAxesCombined, ShieldCheck, Gamepad2, CreditCard, Wrench, LogOut, Menu, X, ChevronRight, LockKeyhole, Monitor } from 'lucide-react';
import { apiRequest } from '../client/api.js';
import { detectBrowserLocale, createI18n, SUPPORTED_LOCALES } from '../i18n/index.js';
import logo from '../../assets/app-icon.svg';
import './nexus.css';
const LiveChat=lazy(()=>import('./LiveChat.jsx'));
const AccountOverview=lazy(()=>import('./AccountOverview.jsx'));
const LegacyWorkspace=lazy(()=>import('../../app.jsx'));
const SecurityDashboardV2=lazy(()=>import('./SecurityDashboardV2.jsx'));
const GameDevDashboard=lazy(()=>import('./GameDevDashboard.jsx'));
const AuthSystem=lazy(()=>import('./AuthSystem.jsx'));
const PaymentSystem=lazy(()=>import('./PaymentSystem.jsx'));
const ROUTES={dashboard:{label:'Overview',icon:LayoutDashboard,minRole:'user'},workspace:{label:'AI Workspace',icon:MessageSquare,minRole:'user'},analytics:{label:'Analytics',icon:ChartNoAxesCombined,minRole:'user'},security:{label:'Security',icon:ShieldCheck,minRole:'dev'},gamedev:{label:'Game Development',icon:Gamepad2,minRole:'dev'},payment:{label:'Billing',icon:CreditCard,minRole:'user'},legacy:{label:'Demo Tools',icon:Wrench,minRole:'user'}};
const rank={user:0,moderator:1,dev:2,admin:3};
const access=(user,route)=>Boolean(user && ROUTES[route] && Object.hasOwn(rank,user.role) && rank[user.role]>=rank[ROUTES[route].minRole]);
const Loading=()=> <div className="nx-loading" role="status"><img src={logo} alt=""/> Loading…</div>;
export default function MainApp(){
  const [session,setSession]=useState(null),[route,setRoute]=useState('dashboard'),[locale,setLocale]=useState(detectBrowserLocale()),[menu,setMenu]=useState(false);
  const user=session?.user;const i18n=createI18n(locale);
  useEffect(()=>{document.documentElement.lang=locale;document.documentElement.dir=i18n.dir;},[locale,i18n.dir]);
  useEffect(()=>{if(!session)return;const controller=new AbortController();const timer=setTimeout(async()=>{try{const result=await apiRequest('/api/auth/refresh',{method:'POST',body:{refreshToken:session.refreshToken},signal:controller.signal});if(!controller.signal.aborted){setSession(result);setRoute(r=>access(result.user,r)?r:'dashboard');}}catch{if(!controller.signal.aborted)setSession(null);}},13*60*1000);return()=>{controller.abort();clearTimeout(timer);};},[session]);
  const navigate=next=>{if(access(user,next)){setRoute(next);setMenu(false);}};
  const signOut=async()=>{try{await apiRequest('/api/auth/logout',{method:'POST',token:session.token});}catch{console.error('Session revocation failed');}finally{setSession(null);setMenu(false);setRoute('dashboard');}};
  if(!user)return <Suspense fallback={<Loading/>}><AuthSystem onAuthSuccess={result=>{setSession(result);setRoute('dashboard');}}/></Suspense>;
  const current=access(user,route)?route:'dashboard';
  return <div className="nx-shell" dir={i18n.dir}>
    {menu&&<button className="nx-overlay" aria-label="Close menu" onClick={()=>setMenu(false)}/>}
    <aside className={`nx-sidebar ${menu?'nx-open':''}`}><div className="nx-brand"><img src={logo} alt=""/><div><strong>Nexus AI<span> Pro</span></strong><small>Intelligence workspace</small></div><button className="nx-icon nx-mobile" onClick={()=>setMenu(false)} aria-label="Close menu"><X size={19}/></button></div><nav aria-label="Main navigation"><p className="nx-nav-label">Workspace</p>{Object.entries(ROUTES).map(([key,item])=>{const Icon=item.icon;const allowed=access(user,key);return <button key={key} className={`nx-nav ${current===key?'nx-active':''}`} aria-current={current===key?'page':undefined} disabled={!allowed} onClick={()=>navigate(key)}><Icon size={19}/><span>{item.label}</span>{!allowed?<LockKeyhole size={14}/>:current===key?<ChevronRight size={15}/>:null}</button>;})}</nav><div className="nx-sidebar-bottom"><label className="nx-muted" htmlFor="nx-locale">Language</label><select id="nx-locale" value={locale} onChange={e=>setLocale(e.target.value)}>{Object.entries(SUPPORTED_LOCALES).map(([k,v])=><option key={k} value={k}>{v.name}</option>)}</select><div className="nx-user"><span className="nx-avatar">{user.username.slice(0,2).toUpperCase()}</span><div><strong>{user.username}</strong><small>{user.role}</small></div><button className="nx-icon" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={19}/></button></div></div></aside>
    <main className="nx-main"><header className="nx-topbar"><button className="nx-icon nx-mobile" aria-label="Open menu" onClick={()=>setMenu(true)}><Menu size={22}/></button><span className="nx-breadcrumb">Workspace <ChevronRight size={15}/> <strong>{ROUTES[current].label}</strong></span><span className="nx-top-status"><Monitor size={16}/> {session.developmentSession?'Local development':'Authenticated'}</span></header><div className="nx-scroll" key={current}><Suspense fallback={<Loading/>}>{current==='dashboard'&&<AccountOverview token={session.token} navigate={navigate}/>} {current==='analytics'&&<AccountOverview token={session.token} navigate={navigate} analytics/>} {current==='workspace'&&<LiveChat token={session.token}/>} {current==='legacy'&&<><p className="nx-notice">Demo tools · simulated features</p><LegacyWorkspace/></>} {current==='security'&&<><p className="nx-notice">Demo scanner · not a vulnerability assessment</p><SecurityDashboardV2/></>} {current==='gamedev'&&<><p className="nx-notice">Sample projects · engine integration not configured</p><GameDevDashboard/></>} {current==='payment'&&<PaymentSystem/>}</Suspense></div></main>
  </div>;
}
