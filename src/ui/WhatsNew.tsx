import { Sheet } from './kit';
import { Icon } from './Icon';
import type { Lang } from '../i18n/strings';

/** what changed in this version and where it is on the screen */
const ITEMS: { icon: string; ar: [string, string]; en: [string, string] }[] = [
  { icon: 'dpline', ar: ['تعديل النقط', 'حدد أي خط أو بولي لاين أو قوس أو دايرة: هتظهر مربعات زرقا. اسحب المربع عشان تحرك النقطة، أو اسحب المستطيل اللي في نص الضلع عشان تحرك الضلع كله.'], en: ['Edit vertices', "Select a line, polyline, arc or circle: blue grips appear. Drag a square to move a vertex, or the bar in a segment's middle to move the whole segment."] },
  { icon: 'plus', ar: ['نقطة جديدة وطول بالأرقام', 'دوس على المربع: يحمر، وتقدر تكتب الطول والزاوية، أو تضيف نقطة، أو تحذفها، أو تخلي الضلع قوس.'], en: ['New vertex and typed length', 'Tap a grip: it turns red; type a length and angle, add or remove a vertex, or bend the segment into an arc.'] },
  { icon: 'link', ar: ['دمج وتعديل البولي لاين', 'حدد كذا خط متصلين ودوس «دمج». وفي الخصائص: قفل وفتح الشكل، عكس الاتجاه، والسُمك. والأوامر JOIN و PEDIT.'], en: ['Join and polyline edit', 'Select connected lines and tap Join. In properties: close/open, reverse, width. Commands JOIN and PEDIT.'] },
  { icon: 'zoom', ar: ['عدسة فوق صباعك', 'وانت بترسم أو بتسحب نقطة، بتظهر دايرة مكبرة فوق صباعك فيها اللي تحته والسناب. زرار «عدسة» في شريط الرسم.'], en: ['A loupe above your finger', 'While you draw or drag a point, a magnified circle shows what is under your finger and the snap. Loupe button on the draw bar.'] },
  { icon: 'hand', ar: ['تثبيت بزرار', 'زرار «تثبيت بزرار» في شريط الرسم: العلامة بتفضل مكانها لما تشيل صباعك، تحركها براحتك، وتدوس «ثبّت النقطة».'], en: ['Place with a button', 'On the draw bar: the crosshair stays when you lift your finger; nudge it, then tap Place point.'] },
  { icon: 'palette', ar: ['ألوان الفرش والمطبخ والحمام', 'كل جزء بياخد خامة من خامات ملفك: سطح المطبخ، الضلف، المقابض، قماش الكنب والسراير، الشاشات، السيراميك والكروم. مكتوب جنبها «مقترحة» وتقدر تغيّرها.'], en: ['Furniture, kitchen and bath colours', "Each part takes one of your model's materials: worktop, fronts, handles, sofa and bed fabric, screens, ceramic and chrome. Marked suggested; you can change them."] },
  { icon: 'walk', ar: ['تجوّل من المكان اللي تختاره', 'زرار «تجوّل» بيوريك مسقط الدور من فوق: اختار الدور ودوس على المكان اللي تبدأ منه. وفيه خريطة صغيرة تدوس عليها تنقلك، وتحفظ المنظر.'], en: ['Walk from where you choose', "Walk shows the level's plan from above: pick a level and tap where to start. A mini-map teleports you, and you can save the view."] },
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
