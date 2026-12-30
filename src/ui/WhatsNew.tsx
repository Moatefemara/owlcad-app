import { Sheet } from './kit';
import { Icon } from './Icon';
import type { Lang } from '../i18n/strings';

/** what changed in this version and where it is on the screen */
const ITEMS: { icon: string; ar: [string, string]; en: [string, string] }[] = [
  { icon: 'owl', ar: ['شكل جديد من عيلة OWLEMAR', 'لوجو OWLCAD الجديد: حرف C من حديد، تجويفه عين البومة وذراعه حاجبها. والألوان كلها بقت أسود ورصاصي وحديد.'], en: ['A new look from the OWLEMAR family', 'The new OWLCAD mark: a steel C whose hollow is the owl\'s eye and whose top arm is its brow. The whole app is now black, grey and steel.'] },
  { icon: 'plan', ar: ['مسقط الدور من الموديل', 'أول زرار في شريط الثري دي «مسقط»: بيقطع الدور اللي تختاره على ارتفاع 1.2 م ويوريه من فوق بخطوط سودا زي المسقط. غيّر الارتفاع أو الدور من الشريط، وقيس عليه.'], en: ['Level plan from the model', 'The first button on the 3D bar, Plan, cuts the level you pick at 1.2 m and shows it from above in black lines like a plan. Change the height or the level from its bar, and measure on it.'] },
  { icon: 'compare', ar: ['مقارنة نسختين من الرسمة', 'زرار المقارنة في الشريط اللي فوق: اختار النسخة التانية، الجديد يظهر أحمر واللي اتشال أخضر، وزرار يقربك على التغييرات.'], en: ['Compare two revisions', 'The compare button on the top bar: pick the other revision; new parts show red and removed parts green, with a button that zooms to the changes.'] },
  { icon: 'excel', ar: ['تصدير Excel', 'جدول الحصر وجداول الريفيت بيطلعوا ملف Excel حقيقي: الأرقام أرقام بوحداتها م و م² و م³، وجاهز للجمع على طول.'], en: ['Excel export', 'Take-off results and Revit schedules export a real Excel file: numbers stay numbers with their units m, m² and m³, ready to sum.'] },
];

export function WhatsNew({ lang, version, onClose }: { lang: Lang; version: string; onClose: () => void }) {
  const ar = lang === 'ar';
  return (
    <Sheet title={ar ? `الجديد في OWLCAD ${version}` : `What's new in OWLCAD ${version}`} onClose={onClose}>
      <ul class="news-list">
        {ITEMS.map((it) => {
          const [h, d] = ar ? it.ar : it.en;
          return (
            <li>
              <span class="news-ic"><Icon name={it.icon} size={20} /></span>
              <div><b>{h}</b><small dir="auto">{d}</small></div>
            </li>
          );
        })}
      </ul>
      <button class="btn wide" data-act="news-ok" onClick={onClose}>{ar ? 'تمام' : 'Got it'}</button>
    </Sheet>
  );
}
