const API = ""; // same-origin

// elements
const toast = document.getElementById("toast");
function showToast(msg){ toast.textContent = msg; toast.classList.add("show"); setTimeout(()=>toast.classList.remove("show"),1500); }

// theme
const themeToggle = document.getElementById("themeToggle");
function applyTheme(t){ if(t==='dark'){ document.body.classList.add('dark'); themeToggle.textContent='Light'; localStorage.setItem('theme','dark'); } else { document.body.classList.remove('dark'); themeToggle.textContent='Dark'; localStorage.setItem('theme','light'); } }
themeToggle.addEventListener('click', ()=> applyTheme(document.body.classList.contains('dark')?'light':'dark'));
applyTheme(localStorage.getItem('theme') || 'light');

// auth state
let token = localStorage.getItem("adm_token") || "";
let role = localStorage.getItem("adm_role") || "";
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");
const listWrap = document.getElementById("listWrap");
const toggleListBtn = document.getElementById("toggleList");

// login modal
const loginModal = document.getElementById("loginModal");
const doLogin = document.getElementById("doLogin");
const closeLogin = document.getElementById("closeLogin");
loginBtn.addEventListener("click", ()=> loginModal.style.display="flex");
closeLogin.addEventListener("click", ()=> loginModal.style.display="none");
doLogin.addEventListener("click", async ()=>{
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value.trim();
  const res = await fetch("/api/auth/login",{ method:"POST", headers:{ "Content-Type":"application/json"}, body: JSON.stringify({ email, password }) });
  const data = await res.json();
  if(!res.ok){ alert(data.message || "Login failed"); return; }
  token = data.token; role = data.role; localStorage.setItem("adm_token", token); localStorage.setItem("adm_role", role);
  loginModal.style.display="none"; logoutBtn.style.display="inline-block"; loginBtn.style.display="none"; showToast("Logged in");
});
logoutBtn.addEventListener("click", ()=>{
  token=""; role=""; localStorage.removeItem("adm_token"); localStorage.removeItem("adm_role");
  logoutBtn.style.display="none"; loginBtn.style.display="inline-block"; showToast("Logged out");
});

// show/hide list
toggleListBtn.addEventListener("click", ()=>{
  const show = listWrap.style.display === "none" || listWrap.style.display === "";
  if(show){
    if(!token){ alert("Admin login required"); return; }
    listWrap.style.display="block"; toggleListBtn.textContent="📁 Hide Applications"; fetchList();
    logoutBtn.style.display = token ? "inline-block" : "none";
    loginBtn.style.display = token ? "none" : "inline-block";
  } else {
    listWrap.style.display="none"; toggleListBtn.textContent="📂 Show Applications";
  }
});

// list rendering
const list = document.getElementById("list");
const search = document.getElementById("search");
const refresh = document.getElementById("refresh");
refresh.addEventListener("click", ()=> fetchList(search.value.trim()));
search.addEventListener("input", ()=> fetchList(search.value.trim()));

function appItem(it){
  return `
    <div class="item" data-id="${it._id}">
      <div class="item-left">
        <img src="${it.photo||''}" class="avatar" onerror="this.style.display='none'"/>
        <div>
          <div class="name">${it.firstName} ${it.lastName}</div>
          <div class="meta">${it.email} • ${it.desiredCourse} • ${new Date(it.createdAt).toLocaleString()}</div>
          <div class="meta">Status: ${it.status||'submitted'}</div>
        </div>
      </div>
      <div class="btns">
        <button class="btn ghost" data-action="view">View</button>
        <button class="btn secondary" data-action="pdf">PDF</button>
        <button class="btn secondary" data-action="email">Email</button>
        <button class="btn secondary" data-action="edit">Edit</button>
        <button class="btn danger" data-action="delete">Delete</button>
      </div>
    </div>
  `;
}
function renderList(items){
  list.innerHTML = items.length ? items.map(appItem).join("") : `<div style="color:var(--muted)">No applications found.</div>`;
}
async function fetchList(q=""){
  const res = await fetch(`/api/applications${q?`?q=${encodeURIComponent(q)}`:''}`, { headers: { Authorization: `Bearer ${token}` }});
  if(!res.ok){ if(res.status===401) alert("Login again"); else alert("Failed to load"); return; }
  const data = await res.json(); renderList(data);
}
list.addEventListener("click", async (e)=>{
  const btn = e.target.closest("button"); if(!btn) return;
  const card = e.target.closest(".item"); const id = card?.dataset.id; const action = btn.dataset.action;
  if(action==="delete"){
    if(!confirm("Delete this application?")) return;
    await fetch(`/api/applications/${id}`, { method:"DELETE", headers:{ Authorization:`Bearer ${token}` }});
    showToast("Deleted"); fetchList(search.value.trim());
  }
  if(action==="view"){
    const res = await fetch(`/api/applications/${id}`, { headers:{ Authorization:`Bearer ${token}` }}); const it = await res.json();
    alert(`Name: ${it.firstName} ${it.lastName}\nEmail: ${it.email}\nCourse: ${it.desiredCourse}\nStatus: ${it.status}\n\nStatement:\n${it.statement}`);
  }
  if(action==="pdf"){
    // download server PDF
    const a = document.createElement("a");
    a.href = `/api/applications/${id}/pdf?auth=${encodeURIComponent(token)}`;
    // small trick since we can't set header via <a>, fallback: open fetch blob
    fetch(`/api/applications/${id}/pdf`, { headers:{ Authorization:`Bearer ${token}` }})
      .then(r=>r.blob()).then(b=>{
        const url = URL.createObjectURL(b);
        a.href = url; a.download = "application.pdf"; a.click(); URL.revokeObjectURL(url);
      });
  }
  if(action==="email"){
    const res = await fetch(`/api/applications/${id}/email`, { method:"POST", headers:{ Authorization:`Bearer ${token}` }});
    const j = await res.json(); if(!res.ok){ alert(j.message||"Email failed"); return; } showToast("Email sent");
  }
  if(action==="edit"){
    const res = await fetch(`/api/applications/${id}`, { headers:{ Authorization:`Bearer ${token}` }}); const it = await res.json();
    // load into form (start from step1)
    ["firstName","lastName","email","phone","dob","gender","address","city","country","postalCode","highSchool","highSchoolGPA","graduationYear","previousDegree","desiredCourse","statement"].forEach(k=>{
      const el = document.getElementById(k); if(el) el.value = it[k] || "";
    });
    updateMiniPreview();
    // go to step1 and set editing id
    document.getElementById('step2').style.display='none';
    document.getElementById('step3').style.display='none';
    document.getElementById('step4').style.display='none';
    document.getElementById('step1').style.display='block';
    setStepIndicators(1);
    document.getElementById('appForm').dataset.editing = id;
    showToast("Loaded for editing");
  }
});

// ---------- Form logic ----------
const fields = {
  firstName: document.getElementById('firstName'),
  lastName: document.getElementById('lastName'),
  email: document.getElementById('email'),
  phone: document.getElementById('phone'),
  dob: document.getElementById('dob'),
  gender: document.getElementById('gender'),
  address: document.getElementById('address'),
  city: document.getElementById('city'),
  country: document.getElementById('country'),
  postalCode: document.getElementById('postalCode'),
  highSchool: document.getElementById('highSchool'),
  highSchoolGPA: document.getElementById('highSchoolGPA'),
  graduationYear: document.getElementById('graduationYear'),
  previousDegree: document.getElementById('previousDegree'),
  desiredCourse: document.getElementById('desiredCourse'),
  statement: document.getElementById('statement'),
  photo: document.getElementById('photo'),
  documents: document.getElementById('documents')
};
const photoPreview = document.getElementById('photoPreview');
const docsPreview = document.getElementById('docsPreview');
fields.photo.addEventListener('change', e=>{
  const f = e.target.files?.[0]; if(!f){ photoPreview.style.display='none'; document.getElementById('miniPhoto').style.display='none'; return; }
  const reader = new FileReader(); reader.onload = ()=>{ photoPreview.src = reader.result; photoPreview.style.display='block'; document.getElementById('miniPhoto').src = reader.result; document.getElementById('miniPhoto').style.display='block'; };
  reader.readAsDataURL(f);
});
fields.documents.addEventListener('change', e=>{
  const files = Array.from(e.target.files||[]); docsPreview.innerHTML = files.map(f=>`<div>${f.name}</div>`).join("");
});

// step nav
function setStepIndicators(n){
  document.getElementById('step1Indicator').style.opacity = n===1?1:.5;
  document.getElementById('step2Indicator').style.opacity = n===2?1:.5;
  document.getElementById('step3Indicator').style.opacity = n===3?1:.5;
  document.getElementById('step4Indicator').style.opacity = n===4?1:.5;
}
document.getElementById('toStep2').addEventListener('click', ()=>{
  if(!fields.firstName.value.trim()||!fields.lastName.value.trim()||!validateEmail(fields.email.value)||!fields.dob.value||!fields.gender.value||!fields.address.value.trim()){
    alert("Please fill required personal fields."); return;
  }
  document.getElementById('step1').style.display='none'; document.getElementById('step2').style.display='block'; setStepIndicators(2);
});
document.getElementById('backTo1').addEventListener('click', ()=>{ document.getElementById('step2').style.display='none'; document.getElementById('step1').style.display='block'; setStepIndicators(1); });
document.getElementById('toStep3').addEventListener('click', ()=>{
  if(!fields.desiredCourse.value || !fields.statement.value.trim()){ alert("Select course and write statement."); return; }
  document.getElementById('step2').style.display='none'; document.getElementById('step3').style.display='block'; setStepIndicators(3);
});
document.getElementById('backTo2').addEventListener('click', ()=>{ document.getElementById('step3').style.display='none'; document.getElementById('step2').style.display='block'; setStepIndicators(2); });
document.getElementById('toStep4').addEventListener('click', ()=>{ renderReview(); document.getElementById('step3').style.display='none'; document.getElementById('step4').style.display='block'; setStepIndicators(4); });
document.getElementById('backTo3').addEventListener('click', ()=>{ document.getElementById('step4').style.display='none'; document.getElementById('step3').style.display='block'; setStepIndicators(3); });

function validateEmail(e){ return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); }
function escapeHtml(t){ return t.replace(/[&<>"']/g,c=>({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c])); }
function renderReview(){
  const rv = document.getElementById('reviewArea');
  rv.innerHTML = `
    <strong>${fields.firstName.value} ${fields.lastName.value}</strong> — ${fields.email.value}<br/>
    <strong>Course:</strong> ${fields.desiredCourse.value}<br/>
    <strong>Statement:</strong><div style="margin-top:.5rem;padding:.5rem;border:1px solid #eef2f7;border-radius:6px">${escapeHtml(fields.statement.value)}</div>
  `;
}

// live mini preview
['firstName','lastName','email','desiredCourse','dob','gender','address','city','country','statement'].forEach(id=>{
  const el = document.getElementById(id); if(el) el.addEventListener('input', updateMiniPreview);
});
function updateMiniPreview(){
  document.getElementById('miniName').textContent = `${fields.firstName.value||''} ${fields.lastName.value||''}`.trim() || '—';
  document.getElementById('miniEmail').textContent = fields.email.value || '—';
  document.getElementById('miniCourse').innerHTML = `<span class="badge">Course</span> ${fields.desiredCourse.value || '—'}`;
  document.getElementById('miniDob').textContent = fields.dob.value || '—';
  document.getElementById('miniGender').textContent = fields.gender.value || '—';
  document.getElementById('miniAddress').textContent = `${fields.address.value||''} ${fields.city.value||''} ${fields.country.value||''}`.trim() || '—';
}
updateMiniPreview();

// submit (create OR admin edit)
document.getElementById('appForm').addEventListener('submit', async (e)=>{
  e.preventDefault();

  // upload files (public endpoint)
  let photoUrl = "", docUrls = [];
  const fd = new FormData();
  if(fields.photo.files[0]) fd.append('photo', fields.photo.files[0]);
  Array.from(fields.documents.files||[]).forEach(f=>fd.append('documents', f));
  if(fd.has('photo') || fd.getAll('documents').length){
    const upRes = await fetch(`/api/public-upload`, { method:"POST", body: fd });
    const up = await upRes.json();
    if(!upRes.ok){ alert(up.message || "Upload failed"); return; }
    photoUrl = up.photo || ""; docUrls = up.documents || [];
  }

  const payload = {
    firstName: fields.firstName.value.trim(),
    lastName: fields.lastName.value.trim(),
    email: fields.email.value.trim(),
    phone: fields.phone.value.trim(),
    dob: fields.dob.value,
    gender: fields.gender.value,
    address: fields.address.value.trim(),
    city: fields.city.value.trim(),
    country: fields.country.value.trim(),
    postalCode: fields.postalCode.value.trim(),
    highSchool: fields.highSchool.value.trim(),
    highSchoolGPA: fields.highSchoolGPA.value.trim(),
    graduationYear: fields.graduationYear.value.trim(),
    previousDegree: fields.previousDegree.value.trim(),
    desiredCourse: fields.desiredCourse.value,
    statement: fields.statement.value.trim(),
    photo: photoUrl,
    documents: docUrls
  };

  const editingId = document.getElementById('appForm').dataset.editing;
  if(editingId && token){
    const res = await fetch(`/api/applications/${editingId}`, { method:"PUT", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${token}` }, body: JSON.stringify(payload) });
    if(!res.ok){ const e = await res.json().catch(()=>({})); alert(e.message||"Update failed"); return; }
    document.getElementById('appForm').dataset.editing = "";
    showToast("Application updated");
    if(listWrap.style.display!=="none") fetchList(search.value.trim());
  } else {
    const res = await fetch(`/api/applications`, { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(payload) });
    if(!res.ok){ const e = await res.json().catch(()=>({})); alert(e.message||"Submission failed"); return; }
    showToast("Application submitted");
  }

  // reset
  e.target.reset(); document.getElementById('photoPreview').style.display='none'; document.getElementById('miniPhoto').style.display='none';
  document.getElementById('step4').style.display='none'; document.getElementById('step1').style.display='block'; setStepIndicators(1); updateMiniPreview();
});

// expose PDF download via token param fallback (optional, not strictly needed now that we fetch/blob)
(function addPdfAuthFallback(){
  const url = new URL(window.location.href);
  const auth = url.searchParams.get("auth"); if(auth) localStorage.setItem("adm_token", auth);
})();
