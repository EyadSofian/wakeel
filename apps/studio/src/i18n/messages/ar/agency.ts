import type { agencyEn } from "../agency";

/** Arabic for `agencyEn` (Modern Standard Arabic). Loaded only when the Studio is in Arabic. */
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
