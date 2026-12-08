/* Roles and permissions screen for the Panda admin panel.
   Owner only. Named roles, one checkbox per action, and a switch that decides whether the guard
   blocks or only records. Self-contained: it injects its own tab, section and menu entry, so the
   only change to the panel is one <script> line in admin.html. */
(function () {
  const E = (s) => escHtml(s == null ? '' : String(s));
  const A = (s) => escAttr(s == null ? '' : String(s));
  const ROLE_AR = { owner: 'المالك', products: 'منتجات', orders: 'طلبات', vendor: 'تاجر' };

  const css = `
  #rolesWrap{display:grid;grid-template-columns:1fr;gap:12px}
  @media(min-width:860px){#rolesWrap{grid-template-columns:300px 1fr}}
  #rolesWrap .rc{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;min-width:0}
  #rolesWrap .rh{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}
  #rolesWrap .rh b{font-size:14px}
  #roleList{display:flex;flex-direction:column;gap:6px}
  #roleList button{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 10px;border-radius:12px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer;font:inherit;font-size:13px;text-align:right}
  #roleList button.on{border-color:var(--gold,#4DAF4A);background:rgba(77,175,74,.10)}
  #roleList .n{font-size:11.5px;color:var(--mute)}
  #roleList .tag{font-size:10.5px;padding:1px 7px;border-radius:99px;background:rgba(127,127,127,.15)}
  #permBox .mod{border-top:1px dashed var(--line);padding:10px 0}
  #permBox .mod:first-child{border-top:0}
  #permBox .modh{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
  #permBox .modh b{font-size:13px}
  #permBox label{display:flex;align-items:center;gap:7px;font-size:13px;padding:3px 0;cursor:pointer}
  #permBox input{width:16px;height:16px;accent-color:var(--gold,#4DAF4A)}
  #permBox .hint{font-size:11.5px;color:var(--mute)}
  #roleBanner{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:14px;margin-bottom:12px;font-size:13px}
  #roleBanner.off{background:rgba(179,84,30,.10);border:1px solid rgba(179,84,30,.35)}
  #roleBanner.on{background:rgba(77,175,74,.12);border:1px solid rgba(77,175,74,.45)}
  #staffTbl{grid-column:1/-1}
  #staffTbl td.hint{white-space:nowrap}
  #staffTbl table{width:100%;border-collapse:collapse;font-size:13px}
  #staffTbl th,#staffTbl td{padding:7px 4px;border-top:1px dashed var(--line);text-align:right}
  #staffTbl th{color:var(--mute);font-weight:600;font-size:12px;border-top:0}
  #staffTbl select{padding:5px 8px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit;font:inherit;font-size:12.5px}
  #newRole{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
  #newRole input,#newRole select{padding:7px 9px;border-radius:9px;border:1px solid var(--line);background:var(--card);color:inherit;font:inherit;font-size:12.5px;min-width:0}
  #newRole input[type=text]{width:110px}
  #rolesWrap .mini{font-size:11.5px;padding:5px 10px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
  #rolesWrap .mini.danger{color:#b3261e;border-color:rgba(179,38,30,.4)}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  let data = null;
  let sel = null;
  let draft = null;
  let busy = false;

  const api = (path, opts) => LM.api(path, Object.assign({ headers: auth() }, opts || {}));

  function build() {
    const tabs = document.querySelector('.adm-tabs');
    if (tabs && !tabs.querySelector('button[data-tab="roles"]')) {
      const b = document.createElement('button');
      b.dataset.tab = 'roles';
      b.dataset.roles = 'owner';
      b.textContent = 'الصلاحيات';
      const before = tabs.querySelector('button[data-tab="activity"]');
      tabs.insertBefore(b, before || null);
      b.addEventListener('click', () => render());
    }
    const content = document.querySelector('.adm-content');
    if (content && !document.getElementById('tab-roles')) {
      const s = document.createElement('section');
      s.id = 'tab-roles';
      s.style.display = 'none';
      s.innerHTML = '<div id="roleBanner"></div><div id="rolesWrap"></div>';
      content.appendChild(s);
    }
    if (typeof navItemsFor === 'function' && !window.__rolesNav) {
      window.__rolesNav = true;
      const orig = navItemsFor;
      window.navItemsFor = function () {
        const groups = orig();
        if (window.role !== 'owner') return groups;
        const item = { t: 'roles', l: 'الصلاحيات', roles: 'owner', ic: '' };
        const last = groups[groups.length - 1];
        if (last) last.items = last.items.concat([item]); else groups.push({ g: 'الصلاحيات', items: [item] });
        return groups;
      };
    }
  }

  function banner() {
    const box = document.getElementById('roleBanner');
    if (!box) return;
    const on = Number(data.enforce) === 1;
    box.className = on ? 'on' : 'off';
    box.innerHTML = on
      ? `<span><b>الصلاحيات مفعّلة.</b> أي طلب من غير صلاحية بيترفض، وبيتسجل في سجل النشاط.</span><button class="mini" id="permToggle">إيقاف مؤقت</button>`
      : `<span><b>الصلاحيات مسجّلة لكن مش مفعّلة.</b> الموظفون بيدخلوا زي الأول. راجع «سجل النشاط» وابحث عن <code>perm_would_block</code> تشوف إيه اللي كان هيتوقف، وبعدين فعّلها.</span><button class="mini" id="permToggle">تفعيل الصلاحيات</button>`;
    box.querySelector('#permToggle').addEventListener('click', async () => {
      if (busy) return;
      if (!on && !confirm('تفعيل الصلاحيات؟ أي موظف من غير صلاحية هيتقفل عليه الجزء ده فورًا.')) return;
      busy = true;
      try { await api('/api/admin/roles', { method: 'PATCH', body: JSON.stringify({ enforce: on ? 0 : 1 }) }); await load(); }
      catch (e) { alert('تعذّر التغيير: ' + (e.message || e)); }
      finally { busy = false; }
    });
  }

  function roleList() {
    return `<div class="rc"><div class="rh"><b>الأدوار</b><span class="n">${data.roles.length}</span></div>
      <div id="roleList">${data.roles.map((r) => `<button data-role="${A(r.key)}" class="${r.key === sel ? 'on' : ''}">
        <span>${E(r.name_ar)}${r.builtin ? ' <span class="tag">أساسي</span>' : ''}</span>
        <span class="n">${r.key === 'owner' ? 'كل الصلاحيات' : r.perms.length + ' صلاحية'}</span></button>`).join('')}</div>
      <div id="newRole">
        <input type="text" id="nrKey" placeholder="key" dir="ltr" maxlength="20">
        <input type="text" id="nrName" placeholder="اسم الدور" maxlength="40">
        <select id="nrFrom">${data.roles.filter((r) => r.key !== 'owner').map((r) => `<option value="${A(r.key)}">نسخ من: ${E(r.name_ar)}</option>`).join('')}</select>
        <button class="mini" id="nrAdd">إضافة دور</button>
      </div></div>`;
  }

  function editor() {
    const role = data.roles.find((r) => r.key === sel);
    if (!role) return '<div class="rc"><div class="empty">اختر دورًا.</div></div>';
    const locked = role.key === 'owner';
    const mods = data.modules.map((m) => {
      const all = m.actions.every(([a]) => draft.has(m.key + '.' + a));
      return `<div class="mod"><div class="modh"><b>${E(m.ar)}</b>${locked ? '' : `<button class="mini" data-mod="${A(m.key)}" data-all="${all ? '0' : '1'}">${all ? 'إلغاء الكل' : 'تحديد الكل'}</button>`}</div>
        ${m.actions.map(([a, label]) => `<label><input type="checkbox" data-perm="${A(m.key + '.' + a)}" ${draft.has(m.key + '.' + a) ? 'checked' : ''} ${locked ? 'disabled' : ''}> ${E(label)}</label>`).join('')}</div>`;
    }).join('');
    return `<div class="rc"><div class="rh"><b>${E(role.name_ar)} <span class="n" dir="ltr">${A(role.key)}</span></b>
        <span style="display:flex;gap:6px">
          ${locked ? '<span class="hint">المالك دايمًا كل الصلاحيات</span>' : `<button class="mini" id="permSave">حفظ</button>${role.builtin ? '' : `<button class="mini danger" id="permDel">حذف الدور</button>`}`}
        </span></div>
      <div id="permBox">${mods}</div>
      <div class="hint" style="margin-top:8px">التغيير بيوصل للموظفين في خلال دقيقة. لو الدور مش مستخدم لحد دلوقتي، مفيش تأثير على حد.</div></div>`;
  }

  function staffBox() {
    return `<div class="rc" id="staffTbl"><div class="rh"><b>الموظفون وأدوارهم</b><span class="n">${data.staff.length}</span></div>
      <table><thead><tr><th>المستخدم</th><th>الدور</th><th>آخر دخول (UTC)</th><th>مرات الدخول</th></tr></thead><tbody>
      ${data.staff.map((s) => `<tr><td>${E(s.display_name || s.username)}<div class="hint" dir="ltr">${E(s.username)}</div></td>
        <td><select data-user="${A(s.username)}">${data.roles.map((r) => `<option value="${A(r.key)}" ${r.key === s.role ? 'selected' : ''}>${E(r.name_ar)}</option>`).join('')}</select></td>
        <td class="hint">${s.last_at ? E(String(s.last_at).slice(0, 16)) : '—'}</td>
        <td class="hint">${s.logins || 0}</td></tr>`).join('')}
      </tbody></table>
      <div class="hint" style="margin-top:8px">كلمات السر وتفعيل الحساب في تاب «المستخدمين».</div></div>`;
  }

  function paint() {
    banner();
    const wrap = document.getElementById('rolesWrap');
    if (!wrap) return;
    wrap.innerHTML = roleList() + `<div style="display:flex;flex-direction:column;gap:12px">${editor()}</div>` + staffBox();
    wrap.querySelectorAll('#roleList button[data-role]').forEach((b) => b.addEventListener('click', () => {
      sel = b.dataset.role;
      const r = data.roles.find((x) => x.key === sel);
      draft = new Set(r ? r.perms : []);
      paint();
    }));
    wrap.querySelectorAll('#permBox input[data-perm]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) draft.add(c.dataset.perm); else draft.delete(c.dataset.perm);
    }));
    wrap.querySelectorAll('#permBox button[data-mod]').forEach((b) => b.addEventListener('click', () => {
      const m = data.modules.find((x) => x.key === b.dataset.mod);
      const on = b.dataset.all === '1';
      m.actions.forEach(([a]) => { if (on) draft.add(m.key + '.' + a); else draft.delete(m.key + '.' + a); });
      paint();
    }));
    const save = wrap.querySelector('#permSave');
    if (save) save.addEventListener('click', async () => {
      if (busy) return; busy = true;
      try { await api('/api/admin/roles', { method: 'PATCH', body: JSON.stringify({ key: sel, perms: [...draft] }) }); await load(); }
      catch (e) { alert('تعذّر الحفظ: ' + (e.message || e)); }
      finally { busy = false; }
    });
    const del = wrap.querySelector('#permDel');
    if (del) del.addEventListener('click', async () => {
      if (busy || !confirm('حذف الدور «' + (data.roles.find((r) => r.key === sel) || {}).name_ar + '»؟')) return;
      busy = true;
      try { await api('/api/admin/roles?key=' + encodeURIComponent(sel), { method: 'DELETE' }); sel = null; draft = null; await load(); }
      catch (e) { alert('تعذّر الحذف: ' + (e.message || e)); }
      finally { busy = false; }
    });
    const add = wrap.querySelector('#nrAdd');
    if (add) add.addEventListener('click', async () => {
      const key = (wrap.querySelector('#nrKey').value || '').trim().toLowerCase();
      const name = (wrap.querySelector('#nrName').value || '').trim();
      const from = wrap.querySelector('#nrFrom').value;
      if (!key || !name) return alert('اكتب key واسم الدور');
      busy = true;
      try { await api('/api/admin/roles', { method: 'POST', body: JSON.stringify({ key, name_ar: name, from }) }); sel = key; await load(); }
      catch (e) { alert('تعذّرت الإضافة: ' + (e.message || e)); }
      finally { busy = false; }
    });
    wrap.querySelectorAll('#staffTbl select[data-user]').forEach((s) => s.addEventListener('change', async () => {
      const u = s.dataset.user;
      try { await api('/api/admin/staff', { method: 'PATCH', body: JSON.stringify({ username: u, role: s.value }) }); await load(); }
      catch (e) { alert('تعذّر تغيير الدور: ' + (e.message || e)); await load(); }
    }));
  }

  async function load() {
    data = await api('/api/admin/roles', { fresh: 1 });
    if (!sel && data.roles.length) sel = data.roles.find((r) => r.key === 'orders') ? 'orders' : data.roles[0].key;
    const r = data.roles.find((x) => x.key === sel);
    draft = new Set(r ? r.perms : []);
    paint();
  }

  async function render() {
    const wrap = document.getElementById('rolesWrap');
    if (!wrap) return;
    if (data) { paint(); return; }
    wrap.innerHTML = '<div class="rc"><div class="empty">جارٍ التحميل…</div></div>';
    try { await load(); }
    catch (e) { if (e.status !== 401) wrap.innerHTML = '<div class="rc"><div class="empty">تعذّر تحميل الصلاحيات. جرّب تحديث الصفحة.</div></div>'; }
  }

  build();
  window.renderRoles = render;
})();
