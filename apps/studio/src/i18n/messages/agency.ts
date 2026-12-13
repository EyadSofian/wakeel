/**
 * Agency workspace (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const agencyEn = {
  "agency.title": "Agency",
  "agency.loading": "Loading the agency",
  "agency.cancel": "Cancel",

  // Opening an agency.
  "agency.open.description":
    "Build and run AI agents for your clients: one workspace per client, your team given access to the ones they work on.",
  "agency.open.name": "Agency name",
  "agency.open.submit": "Open your agency",
  "agency.plan.title": "The Agency plan includes an agency",
  "agency.plan.detail": "Move this workspace to the Agency plan to create client workspaces and manage them from here.",

  // Dashboard header and figures.
  "agency.youAre.owner": "You are owner of this agency.",
  "agency.youAre.admin": "You are admin of this agency.",
  "agency.youAre.developer": "You are developer of this agency.",
  "agency.youAre.billing": "You are billing of this agency.",
  "agency.youAre.support": "You are support of this agency.",
  "agency.stat.clients": "Client workspaces",
  "agency.stat.noCap": "No cap on this plan",
  "agency.stat.left": "{left} of {cap} left",
  "agency.stat.active": "Active clients",
  "agency.stat.suspended": "{count, plural, other {# suspended}}",
  "agency.stat.team": "Team members",
  "agency.tab.clients": "Clients",
  "agency.tab.team": "Team",

  // Clients.
  "agency.clients.new": "New client",
  "agency.clients.empty.title": "No clients yet",
  "agency.clients.empty.detail": "Each client gets its own workspace, with its own agents, knowledge and members.",
  "agency.col.client": "Client",
  "agency.col.workspace": "Workspace",
  "agency.col.status": "Status",
  "agency.col.actions": "Actions",
  "agency.status.active": "Active",
  "agency.status.suspended": "Suspended",
  "agency.clients.open": "Open",
  "agency.clients.suspend": "Suspend",
  "agency.clients.reactivate": "Reactivate",
  "agency.newClient.submit": "Create client workspace",
  "agency.newClient.name": "Client name",
  "agency.newClient.slug": "Workspace address",
  "agency.newClient.slug.help": "Lower-case letters, digits and hyphens.",

  // Team.
  "agency.team.add": "Add team member",
  "agency.col.person": "Person",
  "agency.col.role": "Role",
  "agency.team.allClients": "All clients",
  "agency.team.noneYet": "None yet",
  "agency.team.clientsOf": "Clients {name} can open",
  "agency.team.removeAccessOf": "Remove {name}'s access to {client}",
  "agency.team.giveAccess": "Give access",
  "agency.team.remove": "Remove",
  "agency.addMember.description": "They need a Wakeelk account. They reach no client until you give them access.",
  "agency.addMember.submit": "Add to the agency",
  "agency.addMember.email": "Email",
  "agency.addMember.role.admin": "Admin: manages clients and the team",
  "agency.addMember.role.developer": "Developer: builds in the clients given",
  "agency.addMember.role.support": "Support: helps in the clients given",
  "agency.addMember.role.billing": "Billing: manages client billing",

  // Roles.
  "agency.role.owner": "Owner",
  "agency.role.admin": "Admin",
  "agency.role.developer": "Developer",
  "agency.role.billing": "Billing",
  "agency.role.support": "Support",
  "agency.access.admin": "Admin",
  "agency.access.builder": "Builder",
  "agency.access.viewer": "Viewer",

  // Access to a client.
  "agency.revoke.title": "Remove access to a client",
  "agency.revoke.confirm": "Remove access",
  "agency.revoke.working": "Removing…",
  "agency.revoke.body":
    "{member} can no longer open {client}. They stay on your team, and you can give access again at any time.",
  "agency.grant.title": "Give access to a client",
  "agency.grant.client": "Client",
  "agency.grant.role": "Role in the client's workspace",
} as const;

export const agencyAr: Record<keyof typeof agencyEn, string> = {
  "agency.title": "الوكالة",
  "agency.loading": "جارٍ تحميل الوكالة",
  "agency.cancel": "إلغاء",

  // Opening an agency.
  "agency.open.description":
    "ابنِ وكلاء الذكاء الاصطناعي لعملائك وشغّلهم: مساحة عمل لكل عميل، ويصل كل فرد من فريقك إلى مساحات العملاء الذين يعمل معهم.",
  "agency.open.name": "اسم الوكالة",
  "agency.open.submit": "افتح وكالتك",
  "agency.plan.title": "تتضمن خطة الوكالة وكالة خاصة بك",
  "agency.plan.detail": "انقل مساحة العمل هذه إلى خطة الوكالة لتنشئ مساحات عمل لعملائك وتديرها من هنا.",

  // Dashboard header and figures.
  "agency.youAre.owner": "أنت مالك هذه الوكالة.",
  "agency.youAre.admin": "أنت مشرف في هذه الوكالة.",
  "agency.youAre.developer": "أنت مطوّر في هذه الوكالة.",
  "agency.youAre.billing": "أنت مسؤول الفوترة في هذه الوكالة.",
  "agency.youAre.support": "أنت ضمن فريق الدعم في هذه الوكالة.",
  "agency.stat.clients": "مساحات عمل العملاء",
  "agency.stat.noCap": "لا حد أقصى في هذه الخطة",
  "agency.stat.left": "متبقٍ {left} من {cap}",
  "agency.stat.active": "العملاء النشطون",
  "agency.stat.suspended":
    "{count, plural, =0 {لا عملاء موقوفين} one {عميل موقوف واحد} two {عميلان موقوفان} few {# عملاء موقوفين} many {# عميلًا موقوفًا} other {# عميل موقوف}}",
  "agency.stat.team": "أعضاء الفريق",
  "agency.tab.clients": "العملاء",
  "agency.tab.team": "الفريق",

  // Clients.
  "agency.clients.new": "عميل جديد",
  "agency.clients.empty.title": "لا يوجد عملاء بعد",
  "agency.clients.empty.detail": "يحصل كل عميل على مساحة عمل خاصة به، بوكلائها ومعرفتها وأعضائها.",
  "agency.col.client": "العميل",
  "agency.col.workspace": "مساحة العمل",
  "agency.col.status": "الحالة",
  "agency.col.actions": "الإجراءات",
  "agency.status.active": "نشط",
  "agency.status.suspended": "موقوف",
  "agency.clients.open": "فتح",
  "agency.clients.suspend": "إيقاف",
  "agency.clients.reactivate": "إعادة التفعيل",
  "agency.newClient.submit": "إنشاء مساحة عمل العميل",
  "agency.newClient.name": "اسم العميل",
  "agency.newClient.slug": "عنوان مساحة العمل",
  "agency.newClient.slug.help": "أحرف إنجليزية صغيرة وأرقام وشرطات.",

  // Team.
  "agency.team.add": "إضافة عضو إلى الفريق",
  "agency.col.person": "الشخص",
  "agency.col.role": "الدور",
  "agency.team.allClients": "كل العملاء",
  "agency.team.noneYet": "لا أحد بعد",
  "agency.team.clientsOf": "العملاء الذين يستطيع {name} فتحهم",
  "agency.team.removeAccessOf": "إزالة وصول {name} إلى {client}",
  "agency.team.giveAccess": "منح الوصول",
  "agency.team.remove": "إزالة",
  "agency.addMember.description": "يحتاج إلى حساب في Wakeelk. لا يصل إلى أي عميل حتى تمنحه الوصول.",
  "agency.addMember.submit": "إضافة إلى الوكالة",
  "agency.addMember.email": "البريد الإلكتروني",
  "agency.addMember.role.admin": "مشرف: يدير العملاء والفريق",
  "agency.addMember.role.developer": "مطوّر: يبني في العملاء الممنوحين له",
  "agency.addMember.role.support": "دعم: يساعد في العملاء الممنوحين له",
  "agency.addMember.role.billing": "الفوترة: يدير فوترة العملاء",

  // Roles.
  "agency.role.owner": "مالك",
  "agency.role.admin": "مشرف",
  "agency.role.developer": "مطوّر",
  "agency.role.billing": "الفوترة",
  "agency.role.support": "دعم",
  "agency.access.admin": "مشرف",
  "agency.access.builder": "منشئ",
  "agency.access.viewer": "مشاهد",

  // Access to a client.
  "agency.revoke.title": "إزالة الوصول إلى عميل",
  "agency.revoke.confirm": "إزالة الوصول",
  "agency.revoke.working": "جارٍ الإزالة…",
  "agency.revoke.body":
    "لن يتمكن {member} من فتح {client} بعد الآن. يبقى ضمن فريقك، ويمكنك منحه الوصول مجددًا في أي وقت.",
  "agency.grant.title": "منح الوصول إلى عميل",
  "agency.grant.client": "العميل",
  "agency.grant.role": "الدور في مساحة عمل العميل",
};
