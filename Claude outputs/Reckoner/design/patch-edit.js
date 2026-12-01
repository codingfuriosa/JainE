const fs=require('fs');const F='Project.dc.html';let s=fs.readFileSync(F,'utf8');
const r=(a,b)=>{ if(s.split(a).length!==2) throw new Error('not unique/missing: '+a.slice(0,70)); s=s.replace(a,()=>b); };
const E=' {{ ed }}';
// header: view tools, or the editing bar
r('    <label style="margin-left: auto; display: flex;','    <sc-if value="{{ viewing }}" hint-placeholder-val="{{ true }}"><div style="margin-left: auto; display: flex; align-items: center; gap: 8px">\n    <label style="display: flex;');
r('<path d="M7 14h10v7H7z"/></svg></button>','<path d="M7 14h10v7H7z"/></svg></button>\n    </div></sc-if>\n    <sc-if value="{{ editing }}" hint-placeholder-val="{{ false }}"><div style="margin-left: auto; display: flex; align-items: center; gap: 10px">\n      <span style="font-size: 13px; color: #0f766e; font-weight: 600">Editing - click any outlined value to change it</span>\n      <button style="height: 36px; padding: 0 14px; border: 1px solid #d6dde4; border-radius: 9px; background: #ffffff; color: #0f172a; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer">Cancel</button>\n      <button style="height: 36px; padding: 0 16px; border: 0; border-radius: 9px; background: #0f766e; color: #ffffff; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer">Save changes</button>\n    </div></sc-if>');
// every value that can be changed gets the outline in edit mode
r('<span style="font-size: 14px; color: #334155">{{ r.size }}</span>','<span style="font-size: 14px; color: #334155;'+E+'">{{ r.size }}</span>');
r('<div style="font-size: 22px; font-weight: 800; color: #0f172a; margin-top: 2px">{{ k.value }}</div>','<div style="font-size: 22px; font-weight: 800; color: #0f172a; margin-top: 2px;'+E+'">{{ k.value }}</div>');
r('<span style="font-weight: 700">{{ c.value }}</span>','<span style="font-weight: 700;'+E+'">{{ c.value }}</span>');
r('<span style="font-weight: 700; line-height: 1.4">{{ f.v }}</span>','<span style="font-weight: 700; line-height: 1.4;'+E+'">{{ f.v }}</span>');
r('<div style="font-size: 14px; font-weight: 700; line-height: 1.35">{{ o.title }}</div>','<div style="font-size: 14px; font-weight: 700; line-height: 1.35;'+E+'">{{ o.title }}</div>');
r('<span style="white-space: pre-line"><b>{{ w.title }}</b>{{ w.body }}</span>','<span style="white-space: pre-line;'+E+'"><b>{{ w.title }}</b>{{ w.body }}</span>');
r('<sc-for list="{{ p.amen }}" as="m" hint-placeholder-count="8"><span>{{ m }}</span></sc-for>','<sc-for list="{{ p.amen }}" as="m" hint-placeholder-count="8"><span style="'+E.trim()+'">{{ m }}</span></sc-for>');
r('<div style="font-size: 14px; font-weight: 700; line-height: 1.4">{{ l.addr }}</div>','<div style="font-size: 14px; font-weight: 700; line-height: 1.4;'+E+'">{{ l.addr }}</div>');
r('<div style="font-size: 13px; color: #475569; line-height: 1.45; margin-top: 3px">{{ l.dir }}</div>','<div style="font-size: 13px; color: #475569; line-height: 1.45; margin-top: 3px;'+E+'">{{ l.dir }}</div>');
r('<span>{{ a }}</span></div>','<span style="'+E.trim()+'">{{ a }}</span></div>');
r('<span style="color: #334155; line-height: 1.45">{{ dt.text }}</span>','<span style="color: #334155; line-height: 1.45;'+E+'">{{ dt.text }}</span>');
r('border-radius: 8px; padding: 4px 9px; font-size: 13px">{{ it.name }}','border-radius: 8px; padding: 4px 9px; font-size: 13px;'+E+'">{{ it.name }}');
// logic
r(`"pid":{"editor":"text","default":"dwc"},`,`"pid":{"editor":"text","default":"dwc"},"editing":{"editor":"boolean","default":false},`);
r(`    const pid = this.props.pid ?? 'dwc';`,`    const pid = this.props.pid ?? 'dwc';
    const editing = !!(this.props.editing ?? false);
    const ed = editing ? 'outline: 1.5px dashed #14b8a6; outline-offset: 2px; border-radius: 4px; background: #f0fdfa; cursor: text' : '';`);
r(`      typeStyle: r.rep ? 'font-size: 14px; font-weight: 600; color: #94a3b8' : 'font-size: 15px; font-weight: 700',
      priceStyle: r.ask ? 'font-size: 13.5px; font-weight: 600; color: #b45309' : 'font-size: 19px; font-weight: 800'`,
`      typeStyle: (r.rep ? 'font-size: 14px; font-weight: 600; color: #94a3b8; ' : 'font-size: 15px; font-weight: 700; ') + ed,
      priceStyle: (r.ask ? 'font-size: 13.5px; font-weight: 600; color: #b45309; ' : 'font-size: 19px; font-weight: 800; ') + ed`);
r(`      p: Object.assign({}, p, { offers }), tabs,`,`      p: Object.assign({}, p, { offers }), tabs, ed, editing, viewing: !editing,`);
fs.writeFileSync(F,s);console.log('ok');
