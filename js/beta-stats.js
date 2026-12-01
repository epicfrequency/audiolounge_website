(() => {
  let password='',busy=false,timer,session=0,lastRefresh=0;
  const REFRESH_INTERVAL=3600000;
  function schedule(){clearTimeout(timer);if(password&&!document.hidden)timer=setTimeout(refresh,Math.max(0,REFRESH_INTERVAL-(Date.now()-lastRefresh)));}
  const form=document.querySelector('#stats-login'),content=document.querySelector('#stats-content'),message=document.querySelector('#stats-message');
  const names={macos:'macOS',ios:'iOS & iPadOS',both:'Both',paid:'Paid User',free:'Free User',new:'New User',sent:'Sent',pending:'Pending',sending:'Sending',failed:'Waiting to retry',exhausted:'Retry stopped'};
  const element=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
  const number=value=>value.toLocaleString();
  function bars(target,rows) {
    target.replaceChildren(); const max=Math.max(1,...rows.map(r=>r.count));
    rows.forEach(row=>{const bar=element('div',undefined,'stats-bar'),label=element('div',undefined,'stats-bar-label');label.append(element('span',names[row.label]||row.label),element('strong',number(row.count)));const track=element('div',undefined,'stats-bar-track'),fill=element('div',undefined,'stats-bar-fill');fill.style.width=`${row.count/max*100}%`;track.setAttribute('aria-hidden','true');track.append(fill);bar.append(label,track);target.append(bar);});
  }
  function render(data) {
    const delivery=Object.fromEntries(data.delivery.map(r=>[r.label,r.count]));
    const cards=document.querySelector('#stats-cards');cards.replaceChildren();
    [['Applications',data.total],['New today',data.today],['Invitations sent',delivery.sent||0],['Needs attention',(delivery.failed||0)+(delivery.exhausted||0)]].forEach(([label,value])=>{const card=element('div',undefined,'stats-card');card.append(element('span',label),element('strong',number(value)));cards.append(card);});
    bars(document.querySelector('#platform-chart'),data.platforms);bars(document.querySelector('#delivery-chart'),data.delivery);
    const chart=document.querySelector('#daily-chart'),dailyTable=document.querySelector('#daily-table');chart.replaceChildren();dailyTable.replaceChildren();const max=Math.max(1,...data.daily.map(d=>d.count));
    chart.setAttribute('aria-label',`Daily applications for the last 30 days: ${data.daily.reduce((sum,d)=>sum+d.count,0)} total. A table follows.`);
    const table=element('table'),head=element('thead'),header=element('tr');header.append(element('th','Date'),element('th','Applications'));head.append(header);const body=element('tbody');
    data.daily.forEach((day,index)=>{const column=element('div',undefined,'stats-day'),bar=element('div',undefined,'stats-day-bar');bar.style.height=`${day.count/max*150}px`;bar.title=`${day.date}: ${number(day.count)} applications`;bar.setAttribute('aria-label',bar.title);bar.tabIndex=0;column.append(bar,element('span',index%7===0?day.date.slice(5):'','stats-day-label'));chart.append(column);const row=element('tr');row.append(element('td',day.date),element('td',number(day.count)));body.append(row);});table.append(head,body);dailyTable.append(table);
    const surveys=document.querySelector('#survey-charts');surveys.replaceChildren();
    const titles={status:'Current Audio Lounge status',player:'Primary music player',format:'Primary audio format',library:'Music library size',reasons:'Reasons for choosing Audio Lounge'};
    Object.entries(data.surveys).forEach(([key,rows])=>{const panel=element('section',undefined,'stats-panel');panel.append(element('h2',titles[key]));if(key==='reasons')panel.append(element('p','Applicants may choose up to two reasons.','beta-hint'));const chart=element('div');bars(chart,rows);panel.append(chart);surveys.append(panel);});
    document.querySelector('#stats-updated').textContent=`Updated ${new Date(data.updatedAt).toLocaleString('en-US',{timeZone:data.timeZone})} · Pacific time`;
    document.querySelector('#stats-note').textContent=`${number(data.excludedTests)} test application${data.excludedTests===1?'':'s'} excluded. Pending and sending invitations are processed automatically.`;
  }
  function lock() { session++;password='';clearTimeout(timer);content.hidden=true;form.hidden=false;content.querySelectorAll('#stats-cards,#daily-chart,#daily-table,#platform-chart,#delivery-chart,#survey-charts').forEach(node=>node.replaceChildren());document.querySelector('#dashboard-password').value='';message.textContent='Dashboard locked.';document.querySelector('#dashboard-password').focus(); }
  async function refresh() {
    if(busy||!password)return;busy=true;lastRefresh=Date.now();const current=session;const button=document.querySelector('#stats-refresh');button.disabled=true;form.querySelector('button').disabled=true;clearTimeout(timer);
    try {
      const response=await fetch('/api/beta/stats',{headers:{Authorization:`Bearer ${password}`},cache:'no-store',signal:AbortSignal.timeout(15000)});const data=await response.json();
      if(current!==session)return;
      if(!response.ok){if(response.status===401){lock();message.textContent=data.error;message.dataset.error='true';return;}throw new Error(data.error||'Statistics could not be loaded.');}
      render(data);form.hidden=true;content.hidden=false;message.textContent='';message.dataset.error='false';
    }catch(error){if(current===session){message.textContent=error.message||'Connection lost. Please try again.';message.dataset.error='true';}}
    finally{busy=false;button.disabled=false;form.querySelector('button').disabled=false;if(password&&current===session)schedule();}
  }
  form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;session++;password=document.querySelector('#dashboard-password').value;document.querySelector('#dashboard-password').value='';refresh();});
  document.querySelector('#stats-refresh').addEventListener('click',refresh);document.querySelector('#stats-lock').addEventListener('click',lock);
  document.addEventListener('visibilitychange',schedule);
  window.addEventListener('pagehide',()=>{session++;password='';clearTimeout(timer);content.hidden=true;form.hidden=false;});
})();
