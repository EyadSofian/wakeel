import type { IntegrationProvider } from "@wakeel/contracts/browser";
import { interpolate, type MessageParams, useLocale } from "../../i18n";
import { integrationsAr } from "../../i18n/messages/ar/integrations";
import { type IntegrationMessageKey, integrationsEn } from "../../i18n/messages/integrations";

export function useIntegrationMessages() {
  const { locale } = useLocale();
  const catalogue = locale === "ar" ? integrationsAr : integrationsEn;
  return (key: IntegrationMessageKey, params?: MessageParams) => interpolate(catalogue[key], params);
}

const providers = {
  odoo: { guide: "https://www.odoo.com/documentation/18.0/developer/reference/external_api.html#api-keys" },
  google_sheets: { guide: "https://console.cloud.google.com/iam-admin/serviceaccounts" },
  zoho_crm: { guide: "https://www.zoho.com/developer/oauth/self-client/overview.html" },
} as const;

const copy = {
  en: {
    google_sheets: {
      name: "Google Sheets",
      description: "Connect a Google service account.",
      setup:
        "Download a JSON key from your service account in Google Cloud. Enable the Sheets API and share the spreadsheet with the service account email after connecting.",
    },
    zoho_crm: {
      name: "Zoho CRM",
      description: "Connect a Zoho Self Client.",
      setup:
        "In the Zoho API console, create a Self Client and generate a code with the ZohoCRM.modules.ALL scope. Exchange the code for a refresh token using Zoho’s instructions.",
    },
    keyFile: "Service account key (JSON)",
    chooseFile: "Choose file",
    fileError: "Choose a readable JSON key file of up to 12 KB.",
    accountEmail: "Share spreadsheet with",
    revoke: "Zoho revokes this refresh token. Other connections using the same token will lose access.",
    region: "Data centre",
    clientId: "Client ID",
    clientSecret: "Client secret",
    refreshToken: "Refresh token",
    replaceKey: "Choose the new JSON key file.",
    secretNote: "Credentials are encrypted after you connect.",
    setupTitle: "Set up your account",
    checkHelp: "Check the account details and try again.",
  },
  ar: {
    google_sheets: {
      name: "جداول Google",
      description: "اربط حساب خدمة Google.",
      setup:
        "نزّل مفتاح JSON من حساب الخدمة في Google Cloud. فعّل واجهة جداول Google وشارك ملف الجدول مع بريد حساب الخدمة بعد الربط.",
    },
    zoho_crm: {
      name: "زوهو CRM",
      description: "اربط تطبيق Self Client من زوهو.",
      setup:
        "أنشئ Self Client في وحدة مطوّري زوهو وولّد رمزًا بصلاحية ZohoCRM.modules.ALL. استبدل الرمز برمز تحديث وفق تعليمات زوهو.",
    },
    keyFile: "مفتاح حساب الخدمة (JSON)",
    chooseFile: "اختر ملفًا",
    fileError: "اختر ملف مفتاح JSON قابلًا للقراءة بحجم ١٢ كيلوبايت أو أقل.",
    accountEmail: "شارك ملف الجدول مع",
    revoke: "يلغي زوهو رمز التحديث. تفقد الاتصالات الأخرى التي تستخدم الرمز نفسه صلاحية الوصول.",
    region: "مركز البيانات",
    clientId: "معرّف العميل",
    clientSecret: "السر الخاص بالعميل",
    refreshToken: "رمز التحديث",
    replaceKey: "اختر ملف مفتاح JSON الجديد.",
    secretNote: "تُشفّر بيانات الاعتماد بعد إتمام الربط.",
    setupTitle: "أعدّ حسابك",
    checkHelp: "راجع بيانات الحساب وحاول مرة أخرى.",
  },
} as const;

export function useIntegrationProviderCopy() {
  const { locale } = useLocale();
  const t = useIntegrationMessages();
  const labels = copy[locale === "ar" ? "ar" : "en"];
  return {
    labels,
    provider: (id: IntegrationProvider) => ({
      guide: providers[id].guide,
      ...(id === "odoo"
        ? { name: t("integrations.provider.odoo"), description: t("integrations.about.odoo"), setup: null }
        : labels[id]),
    }),
  };
}

export const integrationProviders = ["odoo", "google_sheets", "zoho_crm"] as const;
