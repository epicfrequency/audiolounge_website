import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

test('dashboard polls hourly, pauses when hidden, throttles tab returns, and clears its password on lock',async()=>{
  let now=0,calls=0,nextId=0;
  const timers=new Map(),nodes=new Map(),documentEvents={};
  class Node {
    constructor(){this.handlers={};this.hidden=false;this.value='';this.style={};this.dataset={};this.children=[];}
    addEventListener(name,fn){this.handlers[name]=fn;}
    replaceChildren(...items){this.children=items;}
    append(...items){this.children.push(...items);}
    setAttribute(){}
    focus(){}
    reportValidity(){return true;}
    querySelector(){return get('#login-button');}
    querySelectorAll(){return [];}
  }
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  const document={hidden:false,querySelector:get,createElement:()=>new Node(),addEventListener:(name,fn)=>documentEvents[name]=fn};
  class ClockDate extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  const context=vm.createContext({document,window:{addEventListener(){}},Date:ClockDate,AbortSignal,setTimeout:(fn,delay)=>{const id=++nextId;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),fetch:async()=>{calls++;return {ok:true,status:200,json:async()=>({total:0,today:0,excludedTests:0,timeZone:'America/Los_Angeles',updatedAt:now,platforms:[],delivery:[],daily:[],surveys:{}})};}});
  vm.runInContext(readFileSync(new URL('../js/beta-stats.js',import.meta.url),'utf8'),context);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  const timer=()=>{assert.equal(timers.size,1);return [...timers.values()][0];};
  get('#dashboard-password').value='not-a-real-secret';get('#stats-login').handlers.submit({preventDefault(){}});await settle();
  assert.equal(calls,1);assert.equal(get('#dashboard-password').value,'');assert.equal(timer().delay,3600000);
  now=30*60000;document.hidden=true;documentEvents.visibilitychange();assert.equal(timers.size,0);
  document.hidden=false;documentEvents.visibilitychange();assert.equal(calls,1);assert.equal(timer().delay,30*60000);
  now=3600000;const due=timer().fn;timers.clear();due();await settle();assert.equal(calls,2);assert.equal(timer().delay,3600000);
  get('#stats-refresh').handlers.click();await settle();assert.equal(calls,3);
  get('#stats-lock').handlers.click();assert.equal(timers.size,0);assert.equal(get('#stats-content').hidden,true);assert.equal(get('#dashboard-password').value,'');
  now+=3600000;documentEvents.visibilitychange();await settle();assert.equal(calls,3);
});
