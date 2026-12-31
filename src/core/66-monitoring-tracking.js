/* =============================================================================================
   MONITORING - TRACKING FOR CAMPAIGN ANALYTICS ONLY (30 Nov 2026, Ayush: "Remove everything stick to one module -
   Campaign Analytics ... whichever feature is used, where things are clicked - Heatmap ... who is using it").
   - USAGE_MAP entries for every Campaign Analytics action (wrapped by usageInstall in 37, logged via usageQueue).
   - MON_SUBTAB.campaigns: the in-page tab each event happened on (37 stores it in erp_usage_events.subtab).
   - CLICK MAP: every click inside the Campaign Analytics screen is stored once as feature
     'campaigns.click_map.record_click_position' with where it landed (x as a share of the screen width, y in pixels
     from the top of the screen, the width it was seen at, the tab and the clicked thing's visible label). No typed
     text, no values - only the position and the button / row / tab name. Monitoring draws these over the real page.
   - A Monitoring preview (?monpreview=1) records nothing, so looking at the heatmap never adds clicks.
   ============================================================================================= */
if(/[?&]monpreview=1/.test(location.search)) window.__monPreview=true;
function monSeg(){
  try{ let seg=String(location.hash||'').replace(/^#\/?/,'').split('/').filter(Boolean);
    const pg=(typeof PAGE!=='undefined')?PAGE:''; if(seg[0]===pg) seg=seg.slice(1); return seg; }catch(e){ return []; }
}
// Campaign Analytics: its tabs are in-page (caTab), never in the hash, so the tab is read from CA_TAB.
const MON_CA_TABS={overview:['campaigns','Campaigns'],ads:['ads','Ads'],audience:['audience','Audience'],
  checklist:['checklist','Checklist'],analytics:['analytics','Analytics'],sources:['sources','Sources']};
function monCaTab(t){
  try{ const k=t||((typeof CA_TAB!=='undefined')?CA_TAB:'overview'); return (MON_CA_TABS[k]||MON_CA_TABS.overview)[0]; }
  catch(e){ return 'campaigns'; }
}
function monCaKey(leaf){ return 'campaigns.'+monCaTab()+'.'+leaf; }
function monCaEnt(kind,id){
  try{ const e=CA_D&&CA_D.ent&&CA_D.ent[kind+':'+id]; return e&&e.name?String(e.name):null; }catch(e){ return null; }
}
function monCaAd(a){
  try{ if(!a) return null; const n=monCaEnt('ad',a.ad_id)||a.name||a.ad_name; const out={};
    if(n) out.title=String(n); if(a.project) out.project=String(a.project); if(a.platform) out.platform=String(a.platform);
    return Object.keys(out).length?out:null; }catch(e){ return null; }
}
function monCaPeriod(v){ try{ const o=(OB_PERIODS||[]).filter(function(x){ return String(x[0])===String(v); })[0]; return o?String(o[1]):String(v); }catch(e){ return String(v); } }

/* ---------------------------------------------------------------- feature map */
if(typeof USAGE_MAP!=='undefined'){
  Object.assign(USAGE_MAP, {
    caTab:{key:function(t){ try{ if(t===CA_TAB) return null; }catch(e){}
        const x=MON_CA_TABS[t]; return x?'campaigns.'+x[0]+'.view_'+x[1].toLowerCase()+'_tab':null; },
      meta:function(t){ const x=MON_CA_TABS[t]; return x?{tab:x[1]}:null; }},
    caPerPick:{key:function(v){ try{ if(String(v)===String(OB_P.period)) return null; }catch(e){} return monCaKey('select_date_range'); },
      meta:function(v){ return {period:monCaPeriod(v)}; }},
    caSt:{key:function(v){ try{ if(v===CA_ST) return null; }catch(e){} return monCaKey('filter_by_status_active_inactive_both'); },
      meta:function(v){ return v?{status:String(v)}:null; }},
    caTypeSet:{key:function(){ return monCaKey('filter_by_campaign_type'); },
      meta:function(k,on){ try{ const t=CA_TYPES.filter(function(x){ return x[0]===k; })[0]; return {type:t?t[1]:String(k), shown:on?'yes':'no'}; }catch(e){ return null; } }},
    caCmpToggle:{key:function(){ return monCaKey('toggle_compare_with_another_period'); },
      meta:function(on){ return {compare:on?'on':'off'}; }},
    caCmpPick:{key:function(){ return monCaKey('select_compare_period'); },
      meta:function(v){ return {compare_with:v==='prev'?'Previous period':monCaPeriod(v)}; }},
    caXcSet:{key:function(){ return monCaKey('toggle_extra_column'); },
      meta:function(tab,k,on){ try{ return {column:(CA_XC_NAMES[k]||String(k)), shown:on?'yes':'no'}; }catch(e){ return null; } }},
    caToggle:{key:function(){ return monCaKey('expand_project_row'); },
      meta:function(i){ try{ const p=window._caP[i]; return p?{project:String(p)}:null; }catch(e){ return null; } }},
    caPlat:{key:function(){ return monCaKey('expand_platform_row'); },
      meta:function(p){ return p?{platform:String(p)}:null; }},
    caCamp:{key:function(){ return monCaKey('expand_campaign_row'); },
      meta:function(id){ const n=monCaEnt('campaign',id); return n?{title:n}:null; }},
    caSet:{key:function(){ return monCaKey('expand_ad_set_row'); },
      meta:function(id){ const n=monCaEnt('adset',id); return n?{title:n}:null; }},
    caAx:function(level){ return 'campaigns.ads.'+(level==='ad'?'expand_ad_row':level==='camp'?'expand_campaign_row':'expand_ad_set_row'); },
    caAu:function(level){ return 'campaigns.audience.'+(level==='camp'?'expand_campaign_row':'expand_audience_row'); },
    caAdOpen:{key:function(){ return monCaKey('open_ad_preview'); },
      meta:function(i){ try{ return monCaAd((window._caAds||[])[i]); }catch(e){ return null; } }},
    caAdOpenRow:{key:function(){ return monCaKey('open_ad_preview'); },
      meta:function(i){ try{ return monCaAd((window._caRowAds||[])[i]); }catch(e){ return null; } }},
    caAdTabOpen:{key:function(){ return monCaKey('open_ad_preview'); },
      meta:function(i){ try{ return monCaAd((window._caAdsTab||[])[i]); }catch(e){ return null; } }},
    // public campaign report (ads-report.html) - super admins and CA_SHARE_PEOPLE only
    caShareSet:{key:function(){ return monCaKey('toggle_public_report_link'); },
      meta:function(on){ return {link:on?'switched on':'switched off'}; }},
    caShareCopy:function(){ return monCaKey('copy_public_report_link'); },
    // Checklist tab
    ckPlat:{key:function(k){ try{ if(k===CK_PLAT) return null; }catch(e){} return 'campaigns.checklist.switch_facebook_google_checklist'; },
      meta:function(k){ return {checklist:k==='google'?'Google Checklist':'Facebook Checklist'}; }},
    ckPdf:{key:'campaigns.checklist.download_checklist_pdf',
      meta:function(){ try{ return {checklist:CK_PLAT==='google'?'Google Checklist':'Facebook Checklist'}; }catch(e){ return null; } }},
    ckShareSet:{key:'campaigns.checklist.toggle_public_checklist_link', meta:function(on){ return {link:on?'switched on':'switched off'}; }},
    ckShareCopy:'campaigns.checklist.copy_public_checklist_link',
    // Analytics tab (45-48): eleven insight cards, each opened with maGo(id); maGo(null) is the Back button
    maGo:{key:function(v){ return v?'campaigns.analytics.open_insight_card':null; },
      meta:function(v){ try{ const m=(MA_REG||[]).filter(function(x){ return x.id===v; })[0]; return {card:m?m.title:String(v)}; }catch(e){ return v?{card:String(v)}:null; } }},
    maSetWin:{key:'campaigns.analytics.select_lookback_window', meta:function(v){ return {window:String(v)+' days'}; }},
    maSetWin2:{key:'campaigns.analytics.select_lookback_window', meta:function(v){ return {window:String(v)+' days'}; }},
    maQTab:{key:'campaigns.analytics.switch_lead_quality_view',
      meta:function(t){ return {view:({camp:'Campaigns',plat:'Google vs Facebook',trend:'Quality trend'})[t]||String(t)}; }},
    maGeoProj:{key:'campaigns.analytics.select_geography_project', meta:function(p){ return p?{project:String(p)}:null; }},
    maSetExtra:{key:'campaigns.analytics.select_budget_optimiser_amount', meta:function(v){ return {amount:String(v)}; }},
    maOpen:{key:'campaigns.analytics.expand_project_row', meta:function(p){ return p?{project:String(p)}:null; }},
    maAllToggle:'campaigns.analytics.toggle_show_all_campaigns',
    // Sources tab (49-crm-sources.js)
    srcPickA:{key:'campaigns.sources.select_date_range', meta:function(v){ return {period:monCaPeriod(v)}; }},
    srcPickB:{key:'campaigns.sources.select_compare_period', meta:function(v){ return {compare_with:v==='prev'?'Previous period':monCaPeriod(v)}; }},
    srcPickP:{key:'campaigns.sources.filter_by_project', meta:function(v){ return {project:v==='all'?'All projects':String(v)}; }},
    srcCmp:{key:'campaigns.sources.toggle_compare_mode', meta:function(on){ return {compare:on?'on':'off'}; }},
    srcToggle:'campaigns.sources.expand_project_or_source_row',
  });
}

/* ---------------------------------------------------------------- the tab each event happened on */
const MON_SUBTAB={
  campaigns:function(){ try{
    const t=(typeof CA_TAB!=='undefined')?CA_TAB:'overview', x=MON_CA_TABS[t]; if(!x) return null;
    if(t==='checklist') return 'Checklist · '+((typeof CK_PLAT!=='undefined'&&CK_PLAT==='google')?'Google':'Facebook');
    if(t==='analytics'&&typeof MA_VIEW!=='undefined'&&MA_VIEW){ const m=(MA_REG||[]).filter(function(r){ return r.id===MA_VIEW; })[0]; return 'Analytics · '+(m?m.title:MA_VIEW); }
    return x[1]; }catch(e){ return null; } },
};

/* ---------------------------------------------------------------- every tracked feature, by tab (for "never used") */
const MON_PLAN={
  campaigns:{label:'Campaign Analytics', page:'campaigns',
    note:'One route (campaigns/0, view key campaigns.overview.view_spend_leads_cost_charts from 37). The six tabs are in-page (caTab) - seg is the CA_TAB id, and view_key is logged on the tab click, without time spent.',
    tabs:[
      {seg:'overview', in_page:true, label:'Campaigns', view_key:'campaigns.campaigns.view_campaigns_tab', subtabs:['Active','Inactive','Both'],
       features:['campaigns.campaigns.select_date_range','campaigns.campaigns.select_custom_date_range','campaigns.campaigns.filter_by_status_active_inactive_both',
         'campaigns.campaigns.toggle_compare_with_another_period','campaigns.campaigns.select_compare_period','campaigns.campaigns.select_custom_compare_range',
         'campaigns.campaigns.toggle_extra_column','campaigns.campaigns.expand_project_row','campaigns.campaigns.expand_platform_row','campaigns.campaigns.expand_campaign_row',
         'campaigns.campaigns.expand_ad_set_row','campaigns.campaigns.open_ad_preview','campaigns.campaigns.show_more_ads',
         'campaigns.campaigns.toggle_public_report_link','campaigns.campaigns.copy_public_report_link']},
      {seg:'ads', in_page:true, label:'Ads', view_key:'campaigns.ads.view_ads_tab', subtabs:['Active','Inactive','Both'],
       features:['campaigns.ads.select_date_range','campaigns.ads.filter_by_status_active_inactive_both','campaigns.ads.toggle_compare_with_another_period',
         'campaigns.ads.select_compare_period','campaigns.ads.toggle_extra_column','campaigns.ads.expand_ad_row','campaigns.ads.expand_campaign_row',
         'campaigns.ads.expand_ad_set_row','campaigns.ads.open_ad_preview','campaigns.ads.toggle_public_report_link','campaigns.ads.copy_public_report_link']},
      {seg:'audience', in_page:true, label:'Audience', view_key:'campaigns.audience.view_audience_tab', subtabs:['Active','Inactive','Both'],
       features:['campaigns.audience.select_date_range','campaigns.audience.filter_by_status_active_inactive_both','campaigns.audience.expand_audience_row',
         'campaigns.audience.expand_campaign_row','campaigns.audience.expand_project_row','campaigns.audience.expand_platform_row']},
      {seg:'checklist', in_page:true, label:'Checklist', view_key:'campaigns.checklist.view_checklist_tab', subtabs:['Facebook Checklist','Google Checklist'],
       features:['campaigns.checklist.switch_facebook_google_checklist','campaigns.checklist.download_checklist_pdf',
         'campaigns.checklist.toggle_public_checklist_link','campaigns.checklist.copy_public_checklist_link']},
      {seg:'analytics', in_page:true, label:'Analytics', view_key:'campaigns.analytics.view_analytics_tab',
       subtabs:['Tomorrow & this month','Watch list','Budget optimiser','Lead quality','Creative performance','Geography','Competitors','Action impact','Early quality','Bookings ahead','Best hours'],
       features:['campaigns.analytics.open_insight_card','campaigns.analytics.select_lookback_window','campaigns.analytics.switch_lead_quality_view',
         'campaigns.analytics.select_geography_project','campaigns.analytics.select_budget_optimiser_amount','campaigns.analytics.expand_project_row',
         'campaigns.analytics.toggle_show_all_campaigns']},
      {seg:'sources', in_page:true, label:'Sources', view_key:'campaigns.sources.view_sources_tab', subtabs:'dynamic',
       features:['campaigns.sources.select_date_range','campaigns.sources.select_custom_date_range','campaigns.sources.select_compare_period',
         'campaigns.sources.filter_by_project','campaigns.sources.toggle_compare_mode','campaigns.sources.expand_project_or_source_row']}
    ],
    gaps:[
      'Time spent per in-page tab: the tabs never change the hash, so only the click into a tab is counted, not how long it stayed open.',
      'Landing tab: opening the page logs campaigns/0 with the old Overview key; which tab it opened on (remembered in localStorage) shows only as the sub-tab.',
      'The old numeric views (cmpSetSource, cmpSetPeriod, cmpShowProject ... in 37) are unreachable since VIEWS.campaigns moved to 40-marketing-modules.js - those entries can never fire.',
      'Opening the column / period dropdowns (caXcOpen, srcPop) - incidental, not mapped.',
      'Background loads (caCkLoad, caAudLoad, caReachLoad, caGisLoad) run on render - not user actions.'
    ]},
};

/* ---------------------------------------------------------------- listeners: inline handlers + the click map */
const MON_CLICK_KEY='campaigns.click_map.record_click_position';
function monQ(key,meta){ try{ if(typeof usageQueue==='function') usageQueue(key,usageActionFromKey(key)||'view',meta||null); }catch(_e){} }
function monClickLabel(el){
  try{ const t=el.closest('button,a,[onclick],[role="button"],.tab,th,tr,label,select,input')||el;
    let s=(t.getAttribute&&(t.getAttribute('title')||t.getAttribute('aria-label')))||'';
    if(!s&&t.tagName==='INPUT') s=(t.getAttribute('placeholder')||t.type||'input')+' box';
    if(!s&&t.tagName==='SELECT') s='dropdown';
    if(!s) s=String(t.innerText||t.textContent||'').replace(/\s+/g,' ').trim();
    if(t.tagName==='TR'&&s.length>40) s='Row: '+s.slice(0,40);
    const kind=t.tagName==='TR'?'row':t.tagName==='TH'?'column header':t.classList&&t.classList.contains('tab')?'tab':(t.tagName==='INPUT'||t.tagName==='SELECT')?'field':(t.tagName==='BUTTON'||t.getAttribute('onclick'))?'button':t.tagName==='A'?'link':'area';
    return {label:s.slice(0,60)||'(empty space)', kind:kind}; }catch(e){ return {label:'?',kind:'area'}; }
}
if(!window._monTrackWired){ window._monTrackWired=true;
  document.addEventListener('click',function(ev){
    try{
      if(window.__monPreview||(typeof PAGE!=='undefined'&&PAGE)!=='campaigns') return;
      const t=ev.target; if(!t||!t.closest) return;
      // the click map: only clicks on the module's own screen (not the menu or the top bar)
      const v=document.getElementById('view');
      if(v&&v.contains(t)){ const r=v.getBoundingClientRect(), w=Math.round(r.width);
        if(w>0){ const lb=monClickLabel(t);
          monQ(MON_CLICK_KEY,{x:Math.round((ev.clientX-r.left)/w*1000)/1000, y:Math.round(ev.clientY-r.top), w:w,
            tab:(typeof CA_TAB!=='undefined'?CA_TAB:'overview'), label:lb.label, kind:lb.kind}); } }
      const el=t.closest('[onclick]'); if(el&&/CA\.showAds\+=/.test(el.getAttribute('onclick')||'')) monQ(monCaKey('show_more_ads'));
    }catch(_e){}
  },true);
  document.addEventListener('change',function(ev){
    try{
      if((typeof PAGE!=='undefined'&&PAGE)!=='campaigns') return;
      const el=ev.target; if(!el||!el.getAttribute) return; const h=el.getAttribute('onchange')||'';
      if(/OB_P\.(from|to)=/.test(h)) monQ(monCaKey('select_custom_date_range'),{date:String(el.value||'')});
      else if(/CA\.cmp\.(from|to)=/.test(h)) monQ(monCaKey('select_custom_compare_range'),{date:String(el.value||'')});
      else if(/SRC\.(from|to|bfrom|bto)=/.test(h)) monQ('campaigns.sources.select_custom_date_range',{date:String(el.value||'')});
    }catch(_e){}
  },true);
}
