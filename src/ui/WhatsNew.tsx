import { Sheet } from './kit';
import { Icon } from './Icon';
import type { Lang } from '../i18n/strings';

/** what changed in this version and where it is on the screen */
const ITEMS: { icon: string; ar: [string, string]; en: [string, string] }[] = [
  { icon: 'text', ar: ['خط السوسة والخطوط العربي القديمة', 'الكتابة اللي بخط السوسة (SOSA و XARAB و XARB) وعيلتها بتترسم بنفس خطوط الأوتوكاد ومكانها، من غير ما تركّب حاجة: 85 خط عربي جوه التطبيق. والبحث والإكسل بيقروها عربي سليم.'], en: ['Old Arabic AutoCAD fonts', 'Text in SOSA, XARAB, XARB and their family is drawn with the same strokes and in the same place as in AutoCAD, with nothing to install: 85 Arabic fonts are built in. Search and Excel read it as proper Arabic.'] },
  { icon: 'door', ar: ['الأبواب والشبابيك باينة في الريفيت', 'الحيطان كانت بتيجي صندوق مقفول والأبواب والشبابيك مدفونة جواها. دلوقتي الفتحات بتتقص زي الريفيت، والأبواب بتتفتح وتتقفل جوه فتحتها.'], en: ['Doors and windows show in Revit models', 'Walls used to arrive as closed boxes with the doors and windows buried inside. Now their openings are cut like in Revit, and doors open and close inside them.'] },
  { icon: 'palette', ar: ['حيطان بلون الدهان', 'حيطان البلوك والخرسانة بتاخد الدهان أو المحارة اللي في ملفك بدل رمادي البلوك، فالموديل بيفتح نور زي الحقيقة.'], en: ['Walls in their paint colour', 'Block and concrete walls take the paint or plaster finish from your file instead of bare block grey, so the model opens light, like the real thing.'] },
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
