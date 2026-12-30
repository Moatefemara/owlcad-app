import { Sheet } from './kit';
import { Icon } from './Icon';
import type { Lang } from '../i18n/strings';

/** what changed in this version and where it is on the screen */
const ITEMS: { icon: string; ar: [string, string]; en: [string, string] }[] = [
  { icon: 'door', ar: ['كل ضلفة ودرفة لوحدها', 'دوس على أي باب أو شباك أو ستارة أو دولاب، وتحت «التشغيل» هتلاقي كل جزء بيتحرك لوحده: تفتحه للآخر أو لنص المسافة بالسلايدر، وتخليه يفتح للناحية التانية، أو تحط مفصلته في الحرف التاني. اللي تعمله بيتحفظ مع الملف.'], en: ['Every leaf and sash on its own', 'Tap a door, window, curtain or cabinet: under Operation each moving part has its own slider, can open to the other side and can hinge on the other edge. Kept with the file.'] },
  { icon: 'modify', ar: ['ضلف وأدراج المطبخ والحمام والدواليب', 'ضلف المطبخ بتفتح من ناحية المفصلة بعيد عن المقبض، والأدراج بتطلع لبره، وجناحين الشباك الجرار الاتنين بيجروا، وباب الأكورديون بيتقفل ويتفتح ضلفة على ضلفة.'], en: ['Kitchen, bath and wardrobe fronts', 'Fronts swing from the edge away from the handle, drawers slide out, both sashes of a sliding window slide and the bifold door folds.'] },
  { icon: 'sun', ar: ['الحيطان السودا اتحلت', 'الحيطان اللي اتقص فيها فتحات الأبواب والشبابيك كانت مقلوبة من جوه لبره، فالظل الناعم كان بيسودها وإنت واقف. اتصلحت، والظل مبقاش ينفع يسوّد أي وش مهما حصل.'], en: ['No more black walls', 'Walls cut for doors and windows were inside out, so the soft shadow turned them black at rest. Fixed, and the shadow can no longer turn any face black.'] },
  { icon: 'palette', ar: ['الخامات أقرب لشكل الريفيت', 'السيراميك بيبان بعراميسه بالمقاس اللي في اسم الخامة (300×600 أو 600×600)، والخشب بعروقه، والرخام والجرانيت بتعريقه. وتقدر تغيّر خامة عنصر أو النوع كله أو الفئة كلها من خامات ملفك، وتفضل محفوظة.'], en: ['Materials closer to Revit', 'Tiles show their joints at the size in the material name, wood a grain, stone a veining. Change a material for one element, its type or its whole category from your file\'s own list; it stays.'] },
  { icon: 'move', ar: ['حرّك أي عنصر', 'من خصائص العنصر «حرّك العنصر»: تزقه بالملّي على X وY وZ عشان تجرب مكان تاني، وترجعه مكانه بلمسة. للعرض بس.'], en: ['Move any element', 'In the element\'s properties, Move element nudges it by mm along X, Y and Z to try another place, and puts it back in one tap. For viewing only.'] },
  { icon: 'pen', ar: ['تعديل النقط في الكاد', 'لما تحدد خط أو بولي لاين على الموبايل، لوحة الخصائص بقت شريط قصير تحت، والرسمة بتتزحلق لوحدها عشان مفيش نقطة تستخبى تحتها. والجريبات بقت على مكانها الصح في الأقواس والبولي لاين المعكوسة.'], en: ['Editing points in CAD', 'On an upright phone the properties panel is a short sheet at the bottom and the drawing slides so no grip hides under it. Grips sit right on mirrored arcs and polylines.'] },
  { icon: 'chain', ar: ['البلوك والكتابة والسبلاين', 'البلوك والكتابة ليهم نقطة واحدة تنقلهم بيها، والسبلاين ليه نقط التحكم بتاعته. وأمر تفكيك البلوك (X) بيفك البلوك لخطوطه عشان تعدل نقطه، والكتابة والتهشير جوه البلوكات المعكوسة بقوا في مكانهم.'], en: ['Blocks, text and splines', 'Blocks and text have one grip to move them, splines their control points. EXPLODE (X) breaks a block into its lines so you can edit them; text and hatches in mirrored blocks sit in place.'] },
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
