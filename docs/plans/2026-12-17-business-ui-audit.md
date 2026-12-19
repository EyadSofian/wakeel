# Audit: الـ business والـ UI، وخطة Knowledge Lake

التاريخ 2026-12-17. اتعمل على `main` عند 6ac53782. المصادر: الـ docs والـ ADRs، والكود في `apps/studio` و`apps/api` و`packages/{inbox,crm,channels}`، والـ baselines في `apps/studio/tests/__baselines__`، والـ research اللي تحت.

## 1. المشروع النهارده في سطور

- **Wakeelk** بدأ كـ "brain" فقط: Studio لبناء الـ agents، وruntime، وBridge API. الـ thesis الأصلي (`docs/02`) كان مانع أي inbox أو channels.
- ADR-112 لـ 115 غيّروا الاتجاه. بقى عندنا inbox omnichannel، وcontacts، وpipelines/deals، وtasks، والـ rules مأخوذة من Avenor.
- **الـ backend أقوى من الـ UI بكتير.** الموجود:
  - inbox فيه cycles وclaim وassign وsnooze وresolve، وResume AI، والـ realtime events؛
  - adapters لـ WhatsApp وMessenger وweb chat وcustom وsimulator؛
  - pipelines فيها stage requirements وlost reasons وlabels وcustom fields وcompanies وtimeline وtask reminders.
- **الـ design system** (ADR-092 و096 و104) فيه:
  - لون turquoise ‎`#2bcfce`‎ هو الـ accent الوحيد؛
  - orange ‎`#ec4d25`‎ هو "highlight" في أماكن محددة ومقفولة؛
  - greys محايدة؛
  - cards من نوع Stat وFeature وChart وProgress؛
  - motion tokens وLucide icons.

## 2. مشاكل الـ UI (من الـ screenshots نفسها)

| الشاشة | المشكلة |
|---|---|
| **Inbox** | عمودين بس. الـ list عرضها ثابت، والـ thread فاضي وواخد حوالي 60% من الشاشة لحد ما تختار محادثة. مفيش عمود views/folders (Mine / Unassigned / All / Team / Snoozed / Closed) بعدّاده، والفلتر مستخبي في dropdown. الـ context panel مش ظاهر كعمود ثابت، ومفيش "Unreplied" أو sort (أقدم / أطول مدة مفتوحة). |
| **Deals** | الـ board مش مالي الارتفاع، ونص الشاشة اللي تحت فاضي. مفيش drag & drop بين الـ stages، ومفيش list/table view ولا forecast. الأعمدة رمادي والكروت أبيض سادة، فالـ stages مش متفرقة بلون. الـ value مكتوب بس من غير progress أو aging. |
| **Channels / Contacts / Tasks** | tiles وجداول بيضا سادة، مفيش hierarchy ومفيش استخدام للـ StatCard وChart وProgress اللي عندنا. Contacts جدول بسيط: مفيش segments ولا lifecycle ولا import ولا merge. |
| **عام** | الألوان أبيض وأسود بس، والـ accent بيظهر على الـ primary button بس تقريبًا. الـ motion tokens مش مستخدمة في الشاشات الجديدة (مفيش list enter أو board reorder). المساحة مش مستغلة: max-width وpadding كبير، والصفحات مش full-height. |

**السبب الجذري:** الشاشات اتبنت كـ "صفحة dashboard" (header + cards + content). الـ inbox والـ CRM نوعهم "workspace app": full-bleed، أعمدة قابلة لتغيير الحجم، وكثافة عالية. محتاجين **layout تاني في `packages/ui`** (مثلًا `AppFrame` بثلاث أو أربع panes) بدل ما نحط كل حاجة جوه `DashboardFrame`.

## 3. الـ gaps في الـ business (اللي يخلّي المنتج "شغّال صح")

**Inbox** (المرجع respond.io، المصادر في §5):
1. عمود Views: All / Mine / Unassigned / Collaborations / Team / Custom (saved filters) بعدّادات وblue dot.
2. فلتر الحالة (Open / Snoozed / Closed) + Unreplied + sort (Newest / Oldest / Longest open).
3. **Close with category + summary**، والـ summary يكتبه الـ AI. الـ category تبقى إجبارية لو الـ workspace عايز كده. ده اللي بيدّي reports حقيقية.
4. Snippets (ردود جاهزة بـ `/`)، وAI assist في الـ composer (tone / translate / fix)، وcomments داخلية بـ @mention.
5. Contact panel ثابت: lifecycle stage، والـ assignee، والـ tags، والـ custom fields، والـ deals المفتوحة، والـ tasks، والمحادثات القديمة، والمرفقات.
6. **Lifecycle stages** على الـ contact (New lead → Qualified → Customer …)، تتغير يدوي أو من الـ agent كـ tool معلن. ده الرابط بين الـ inbox والـ CRM.
7. Notifications center (مفيش notifications في الكود خالص، والـ task reminders لسه "in-app" على الورق).
8. Instagram ظاهر في "Connect a channel" بس مفيش adapter في `packages/channels` (محتاج تأكيد إنه مش متغطي في `messenger.ts`). Telegram وEmail في الـ contract بس.

**CRM:**
1. Drag & drop على الـ board، مع stage requirements (لو ناقص field يفتح dialog بيه).
2. List/table view للـ deals بأعمدة وفلاتر وsort وbulk actions.
3. Weighted forecast (probability لكل stage)، وdeal aging (أيام في الـ stage)، وrotting indicator.
4. Contacts وCompanies كـ "database" حقيقية: views محفوظة، وfilters مركبة، وimport CSV، وmerge duplicates (مؤجلين في ADR-112).
5. Tasks: calendar/agenda view، وربط بالـ inbox (task من رسالة).
6. Reports: الـ conversations حسب الـ close category، والـ first response time، والـ pipeline conversion. (Phase 42 في ADR-112.)

## 4. Knowledge Lake: اللي لقيته فعلًا

- **مفيش feature منشورة اسمها Knowledge Lake** في docs Botpress ولا في الـ blog.
- الذكر الوحيد العلني في [botpress/packages PR #708](https://github.com/botpress/packages/pull/708) (نوفمبر 2026). بيقول إن Knowledge Lake بتتنقل لـ Cloudflare Workers وDurable Objects، وبتستخدم **gravity** عشان تعمل **topic clustering**.
- [gravity](https://github.com/botpress/packages/tree/master/gravity) package داخلي، ووظيفته:
  - ياخد embeddings ويعمل UMAP (cosine، لـ 5 أبعاد)؛
  - بعدين HDBSCAN يطلع clusters، وكل cluster ليه centroid و`assignRadius`، والنقط اللي ملهاش cluster تتعلّم noise؛
  - deterministic، ونقدر نضيف نقطة جديدة لـ cluster موجود بالـ cosine distance.
- **استنتاج (مش مؤكد):** Knowledge Lake طبقة فوق الـ knowledge بتجمع المحتوى (وغالبًا أسئلة المستخدمين) في topics. بكده تقدر:
  - تعرض "خريطة" للمعرفة؛
  - تكتشف الـ gaps، يعني أسئلة كتير مفيش لها مصدر؛
  - تكتشف التكرار والتعارض بين المصادر؛
  - توجّه الـ retrieval حسب الـ topic.
- **عندنا أساس قوي:** ADR-087 فيه hybrid search وchunking وversions وconnectors، وembeddings بـ 1024 بُعد في pgvector.

**اقتراح لـ Wakeelk Knowledge Lake** (concepts only، من غير نسخ كود):
1. **Lake = كل المعرفة على مستوى الـ workspace** (مش لكل agent). مصادر من files وsites وtables وconnectors، و**كمان المحادثات المقفولة** (الـ summaries + الـ close categories من الـ inbox).
2. **Topics:** clustering دوري على embeddings الـ chunks، يطلع topics بأسماء يكتبها الـ LLM، وكل topic معاه عدد المصادر.
3. **Gaps:** clustering على أسئلة العملاء الحقيقية. أي cluster أسئلة مالوش chunks قريبة يبقى "knowledge gap"، وجنبه زرار "اكتب إجابة" يتحفظ كـ rich text في الـ lake.
4. **Conflicts و freshness:** chunks في نفس الـ topic فيها أرقام أو تواريخ مختلفة تتعلّم "تعارض"، ومصدر قديم من غير recrawl يتعلّم "قديم".
5. الـ agent يختار من الـ lake بالـ topics أو بالـ tags بدل ما يختار KB كامل.
6. التنفيذ عندنا: UMAP + HDBSCAN في worker job. الـ clustering ممكن ب lib مفتوحة (MIT/Apache) أو Python في الـ worker، وده قرار محتاج ADR. مفيش Cloudflare.

## 5. المصادر

- respond.io: [getting started](https://respond.io/help/inbox/getting-started-with-inbox.md)، [assign & close](https://respond.io/help/inbox/assigning-and-closing-a-conversation)، [filter & sort](https://respond.io/help/inbox/filtering-and-sorting-conversations-in-inbox)، [collaborating](https://respond.io/help/inbox/collaborating-with-your-team-in-inbox)، [contact details](https://respond.io/help/contacts/contact-details)، [AI prompts](https://respond.io/help/inbox/interacting-with-ai-prompts)، [team inbox](https://respond.io/team-inbox).
- Botpress: [PR #708](https://github.com/botpress/packages/pull/708)، [gravity](https://github.com/botpress/packages/tree/master/gravity)، [KB intro](https://docs.botpress.com/studio/concepts/knowledge-base/introduction/)، [add sources](https://docs.botpress.com/studio/concepts/knowledge-base/add-sources/).
- CRM boards: مراجعات عامة ([Streak](https://www.streak.com/post/visual-pipeline-crm)، [Pipedrive](https://www.pipedrive.com/en/crm/compare/crm-tool)). الشائع فيها: drag & drop، وweighted forecast، وdeal aging، وtable view جنب الـ kanban.

## 6. الخطة المقترحة (كل خطوة PR أو stack صغير، بالترتيب)

| # | الشغل | محتاج |
|---|---|---|
| A | **ADR: ألوان وsurfaces جديدة.** تحديد مكان البرتقاني واللبني والأزرق، وcards ملونة لكل نوع (stage tints، channel colours، tinted stat cards). | قرارك في اللون (سؤال 1) |
| B | **ADR + `AppFrame` في `packages/ui`:** layout بأعمدة resizable وfull-height للـ inbox والـ CRM والـ contacts. | — |
| C | **Inbox v2:** views column، والـ filters والـ sort، وcontact panel ثابت، وclose category + AI summary، وsnippets، وAI assist، وmentions. | ADR صغير للـ close categories والـ snippets |
| D | **CRM v2:** drag & drop، وtable view، وforecast، وaging، وstage colours، وtasks calendar. | — |
| E | **Contacts as database:** lifecycle stages، وsaved views، وimport CSV، وmerge. | قبولك إن import وmerge يطلعوا من "deferred" |
| F | Notifications center، وInstagram adapter أو شيل الـ tile لحد ما يتعمل. | — |
| G | **Knowledge Lake:** ADR بعد ما C–E يخلصوا، ثم topics، ثم gaps، ثم conflicts. | ADR بموافقتك |

كل شاشة تعدّي الـ screenshot loop والـ 7 quality gates، بـ light وdark وRTL.
