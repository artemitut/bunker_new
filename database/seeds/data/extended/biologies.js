'use strict';

const { L } = require('../localized');

/**
 * Розширений набір біологій (50): стать, віковий діапазон (конкретний вік обирається
 * випадково в межах age_min..age_max) та орієнтація, плюс особливість, що впливає на гру.
 */
module.exports = [
  {
    code: 'female_pregnant_early',
    name: L('Жінка, гетеросексуальна, вагітна (2-й місяць)', 'Woman, heterosexual, pregnant (2nd month)', 'Frau, heterosexuell, schwanger (2. Monat)'),
    description: L(
      'Поки про вагітність не знає ніхто, навіть батько дитини. Через сім місяців у бункері стане на одну людину більше.',
      'Nobody knows about the pregnancy yet, not even the father. In seven months the bunker will have one more mouth to feed.',
      'Noch weiß niemand von der Schwangerschaft, nicht einmal der Vater. In sieben Monaten gibt es im Bunker einen Esser mehr.'
    ),
    rarity: 'rare', weight: 4, gender: 'female', age_min: 21, age_max: 34, orientation: 'heterosexual',
  },
  {
    code: 'female_pregnant_late',
    name: L('Жінка, гетеросексуальна, вагітна (8-й місяць)', 'Woman, heterosexual, pregnant (8th month)', 'Frau, heterosexuell, schwanger (8. Monat)'),
    description: L(
      'Пологи можуть початися будь-якої ночі. Без лікаря чи акушерки це буде дуже ризиковано.',
      'Labour could start any night now. Without a doctor or midwife it will be very risky.',
      'Die Wehen können jede Nacht einsetzen. Ohne Arzt oder Hebamme wird es sehr riskant.'
    ),
    rarity: 'rare', weight: 3, gender: 'female', age_min: 23, age_max: 38, orientation: 'heterosexual',
  },
  {
    code: 'female_pregnant_twins',
    name: L('Жінка, гетеросексуальна, вагітна двійнею', 'Woman, heterosexual, pregnant with twins', 'Frau, heterosexuell, schwanger mit Zwillingen'),
    description: L(
      'Четвертий місяць, і на УЗД — двоє. Два майбутні мешканці бункера за ціною одного місця… поки що.',
      'Fourth month, and the scan shows two. Two future bunker residents for the price of one place… for now.',
      'Vierter Monat, und im Ultraschall sind es zwei. Zwei künftige Bunkerbewohner zum Preis eines Platzes … vorerst.'
    ),
    rarity: 'epic', weight: 2, gender: 'female', age_min: 24, age_max: 35, orientation: 'heterosexual',
  },
  {
    code: 'female_mother_of_four',
    name: L('Жінка, гетеросексуальна, мати чотирьох дітей', 'Woman, heterosexual, mother of four', 'Frau, heterosexuell, Mutter von vier Kindern'),
    description: L(
      'Пережила чотири безсонні немовлячі роки поспіль. Бункер для неї — просто ще одна шумна кімната.',
      'Survived four sleepless baby years in a row. To her, the bunker is just one more noisy room.',
      'Hat vier schlaflose Babyjahre hintereinander überstanden. Für sie ist der Bunker nur ein weiteres lautes Zimmer.'
    ),
    rarity: 'uncommon', weight: 6, gender: 'female', age_min: 30, age_max: 44, orientation: 'heterosexual',
  },
  {
    code: 'male_father_of_five',
    name: L('Чоловік, гетеросексуальний, батько п’ятьох дітей', 'Man, heterosexual, father of five', 'Mann, heterosexuell, Vater von fünf Kindern'),
    description: L(
      'Доведена плодючість і залізні нерви. Уміє ділити один пиріг на сімох без бійки.',
      'Proven fertility and nerves of steel. Can split one pie seven ways without a fight.',
      'Nachgewiesene Fruchtbarkeit und Nerven aus Stahl. Kann einen Kuchen ohne Streit durch sieben teilen.'
    ),
    rarity: 'uncommon', weight: 6, gender: 'male', age_min: 33, age_max: 50, orientation: 'heterosexual',
  },
  {
    code: 'male_late_father',
    name: L('Чоловік, гетеросексуальний, пізній батько', 'Man, heterosexual, late father', 'Mann, heterosexuell, später Vater'),
    description: L(
      'Перша дитина народилася, коли йому було шістдесят. Лікарі кажуть, що він здатен і на другу.',
      'His first child was born when he was sixty. Doctors say he could manage a second one.',
      'Sein erstes Kind kam zur Welt, als er sechzig war. Die Ärzte sagen, ein zweites sei durchaus drin.'
    ),
    rarity: 'rare', weight: 4, gender: 'male', age_min: 58, age_max: 68, orientation: 'heterosexual',
  },
  {
    code: 'female_last_chance_mother',
    name: L('Жінка, гетеросексуальна, «останній шанс» на дитину', 'Woman, heterosexual, “last chance” for a baby', 'Frau, heterosexuell, „letzte Chance“ auf ein Kind'),
    description: L(
      'Роками відкладала материнство на потім. Тепер «потім» може і не настати — якщо її не візьмуть.',
      'Kept putting motherhood off for later. Now “later” may never come — unless she gets a place.',
      'Hat das Muttersein jahrelang aufgeschoben. Jetzt kommt „später“ vielleicht nie — außer sie bekommt einen Platz.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 39, age_max: 46, orientation: 'heterosexual',
  },
  {
    code: 'female_menopause',
    name: L('Жінка, гетеросексуальна, у менопаузі', 'Woman, heterosexual, in menopause', 'Frau, heterosexuell, in den Wechseljahren'),
    description: L(
      'Дітей уже не буде, зате енергії вистачить на трьох. Припливи жару в холодному бункері — навіть плюс.',
      'No more children, but energy enough for three. Hot flushes in a cold bunker are almost a bonus.',
      'Kinder kommen keine mehr, dafür Energie für drei. Hitzewallungen im kalten Bunker sind fast ein Vorteil.'
    ),
    rarity: 'common', weight: 7, gender: 'female', age_min: 49, age_max: 58, orientation: 'heterosexual',
  },
  {
    code: 'male_centenarian',
    name: L('Чоловік, гетеросексуальний, довгожитель', 'Man, heterosexual, centenarian', 'Mann, heterosexuell, Hundertjähriger'),
    description: L(
      'Пережив уже не один кінець світу й щоранку робить зарядку. Але сходи — не його друзі.',
      'Has lived through more than one end of the world and still does morning exercises. Stairs are not his friends, though.',
      'Hat schon mehr als einen Weltuntergang erlebt und macht noch jeden Morgen Gymnastik. Treppen sind allerdings nicht seine Freunde.'
    ),
    rarity: 'epic', weight: 2, gender: 'male', age_min: 90, age_max: 100, orientation: 'heterosexual',
  },
  {
    code: 'female_centenarian',
    name: L('Жінка, гетеросексуальна, довгожителька', 'Woman, heterosexual, centenarian', 'Frau, heterosexuell, Hundertjährige'),
    description: L(
      'Пам’ятає рецепти, яких немає в жодній книжці, й лікує застуду травами. Ходить із ціпком, але швидко.',
      'Remembers recipes found in no book and cures colds with herbs. Walks with a cane — but quickly.',
      'Kennt Rezepte, die in keinem Buch stehen, und heilt Erkältungen mit Kräutern. Geht am Stock — aber flott.'
    ),
    rarity: 'epic', weight: 2, gender: 'female', age_min: 88, age_max: 100, orientation: 'heterosexual',
  },
  {
    code: 'male_widower_senior',
    name: L('Чоловік, гетеросексуальний, літній вдівець', 'Man, heterosexual, elderly widower', 'Mann, heterosexuell, älterer Witwer'),
    description: L(
      'Сорок років прожив із дружиною душа в душу. Тепер тихий, працьовитий і дуже самотній.',
      'Spent forty happy years with his wife. Now quiet, hard-working and very lonely.',
      'Hat vierzig glückliche Jahre mit seiner Frau verbracht. Jetzt ist er still, fleißig und sehr einsam.'
    ),
    rarity: 'common', weight: 6, gender: 'male', age_min: 66, age_max: 79, orientation: 'heterosexual',
  },
  {
    code: 'female_grandmother',
    name: L('Жінка, гетеросексуальна, бабуся шістьох онуків', 'Woman, heterosexual, grandmother of six', 'Frau, heterosexuell, Großmutter von sechs Enkeln'),
    description: L(
      'Нагодує, посварить і зв’яже шкарпетки кожному. Найсуворіший і найдобріший мешканець бункера.',
      'Will feed you, scold you and knit socks for everyone. The strictest and kindest person in the bunker.',
      'Füttert, schimpft und strickt jedem Socken. Die strengste und gütigste Person im Bunker.'
    ),
    rarity: 'common', weight: 7, gender: 'female', age_min: 62, age_max: 78, orientation: 'heterosexual',
  },
  {
    code: 'male_twin_young',
    name: L('Чоловік, гетеросексуальний, один із близнюків', 'Man, heterosexual, one of twins', 'Mann, heterosexuell, ein Zwilling'),
    description: L(
      'Його брат-близнюк залишився нагорі. Він досі відчуває, що той живий.',
      'His twin brother stayed up on the surface. He still feels that he is alive.',
      'Sein Zwillingsbruder ist oben geblieben. Er spürt immer noch, dass er lebt.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 19, age_max: 28, orientation: 'heterosexual',
  },
  {
    code: 'female_twin_young',
    name: L('Жінка, гетеросексуальна, одна з близнючок', 'Woman, heterosexual, one of twins', 'Frau, heterosexuell, ein Zwilling'),
    description: L(
      'Вони з сестрою завжди міняли одна одну на іспитах. Тепер треба впоратися самій.',
      'She and her sister always swapped places at exams. Now she has to manage on her own.',
      'Sie und ihre Schwester haben bei Prüfungen immer die Rollen getauscht. Jetzt muss sie es allein schaffen.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 19, age_max: 28, orientation: 'heterosexual',
  },
  {
    code: 'male_giant',
    name: L('Чоловік, гетеросексуальний, двометровий велетень', 'Man, heterosexual, two-metre giant', 'Mann, heterosexuell, Zwei-Meter-Riese'),
    description: L(
      'Підніме генератор сам, але їсть за двох і постійно б’ється головою об двері.',
      'Can lift a generator on his own, but eats for two and keeps hitting his head on door frames.',
      'Hebt einen Generator allein, isst aber für zwei und stößt sich ständig den Kopf am Türrahmen.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 22, age_max: 35, orientation: 'heterosexual',
  },
  {
    code: 'female_petite',
    name: L('Жінка, гетеросексуальна, мініатюрна (150 см)', 'Woman, heterosexual, petite (150 cm)', 'Frau, heterosexuell, zierlich (150 cm)'),
    description: L(
      'Їсть мало, пролазить у будь-яку вентиляційну шахту й важить менше за мішок картоплі.',
      'Eats little, squeezes through any ventilation shaft and weighs less than a sack of potatoes.',
      'Isst wenig, passt durch jeden Lüftungsschacht und wiegt weniger als ein Sack Kartoffeln.'
    ),
    rarity: 'uncommon', weight: 6, gender: 'female', age_min: 20, age_max: 38, orientation: 'heterosexual',
  },
  {
    code: 'male_stocky',
    name: L('Чоловік, гетеросексуальний, кремезний коротун', 'Man, heterosexual, short and stocky', 'Mann, heterosexuell, klein und stämmig'),
    description: L(
      'Низький, широкий і сильний, як ведмідь. Ідеальний для робіт у тісних тунелях.',
      'Short, broad and strong as a bear. Perfect for work in cramped tunnels.',
      'Klein, breit und stark wie ein Bär. Ideal für Arbeiten in engen Tunneln.'
    ),
    rarity: 'common', weight: 7, gender: 'male', age_min: 28, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'female_tall_strong',
    name: L('Жінка, гомосексуальна, висока й сильна', 'Woman, homosexual, tall and strong', 'Frau, homosexuell, groß und kräftig'),
    description: L(
      'Колишня баскетболістка під метр дев’яносто. Дістане з верхньої полиці що завгодно — і кого завгодно.',
      'A former basketball player close to 1.90 m. Can reach anything on the top shelf — and anyone.',
      'Ehemalige Basketballerin mit fast 1,90 m. Kommt an alles im obersten Regal heran — und an jeden.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 24, age_max: 36, orientation: 'homosexual',
  },
  {
    code: 'male_universal_donor',
    name: L('Чоловік, гетеросексуальний, кров 0(I) резус-негативна', 'Man, heterosexual, blood type O negative', 'Mann, heterosexuell, Blutgruppe 0 negativ'),
    description: L(
      'Універсальний донор: його кров підійде будь-кому. Ходяча станція переливання.',
      'Universal donor: his blood suits anyone. A walking blood bank.',
      'Universalspender: Sein Blut passt zu jedem. Eine wandelnde Blutbank.'
    ),
    rarity: 'rare', weight: 4, gender: 'male', age_min: 22, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'female_rare_blood',
    name: L('Жінка, бісексуальна, рідкісна група крові AB(IV) Rh−', 'Woman, bisexual, rare blood type AB negative', 'Frau, bisexuell, seltene Blutgruppe AB negativ'),
    description: L(
      'Якщо їй знадобиться переливання, донора майже напевно не знайдеться. Краще їй не травмуватися.',
      'If she ever needs a transfusion, there will almost certainly be no donor. She had better not get hurt.',
      'Braucht sie je eine Transfusion, findet sich fast sicher kein Spender. Sie sollte sich besser nicht verletzen.'
    ),
    rarity: 'rare', weight: 4, gender: 'female', age_min: 24, age_max: 40, orientation: 'bisexual',
  },
  {
    code: 'male_color_blind',
    name: L('Чоловік, гетеросексуальний, дальтонік', 'Man, heterosexual, colour-blind', 'Mann, heterosexuell, farbenblind'),
    description: L(
      'Не відрізняє червоне від зеленого. Не підпускайте його до дротів і стиглих помідорів.',
      'Can’t tell red from green. Keep him away from wiring and ripe tomatoes.',
      'Kann Rot nicht von Grün unterscheiden. Haltet ihn von Kabeln und reifen Tomaten fern.'
    ),
    rarity: 'common', weight: 7, gender: 'male', age_min: 20, age_max: 50, orientation: 'heterosexual',
  },
  {
    code: 'female_tetrachromat',
    name: L('Жінка, гетеросексуальна, тетрахроматка', 'Woman, heterosexual, tetrachromat', 'Frau, heterosexuell, Tetrachromatin'),
    description: L(
      'Бачить мільйони відтінків, недоступних іншим. Помітить цвіль, отруту чи підробку з першого погляду.',
      'Sees millions of shades others can’t. Spots mould, poison or a forgery at first glance.',
      'Sieht Millionen Farbtöne, die anderen verborgen bleiben. Erkennt Schimmel, Gift oder Fälschungen auf den ersten Blick.'
    ),
    rarity: 'legendary', weight: 1, gender: 'female', age_min: 22, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'female_supertaster',
    name: L('Жінка, пансексуальна, супердегустаторка', 'Woman, pansexual, supertaster', 'Frau, pansexuell, Superschmeckerin'),
    description: L(
      'Відчуває найменший присмак гнилі чи хімії. Живий детектор зіпсованої їжі — і найвибагливіший їдець.',
      'Tastes the faintest hint of rot or chemicals. A living spoiled-food detector — and the pickiest eater.',
      'Schmeckt den leisesten Hauch von Fäulnis oder Chemie. Ein lebender Detektor für verdorbenes Essen — und die wählerischste Esserin.'
    ),
    rarity: 'rare', weight: 3, gender: 'female', age_min: 20, age_max: 40, orientation: 'pansexual',
  },
  {
    code: 'male_highlander',
    name: L('Чоловік, гетеросексуальний, горянин', 'Man, heterosexual, highlander', 'Mann, heterosexuell, Bergbewohner'),
    description: L(
      'Виріс високо в горах: великі легені, спокійне серце. Коли кисню бракує, він дихає легше за всіх.',
      'Grew up high in the mountains: big lungs, calm heart. When oxygen runs low, he breathes easier than anyone.',
      'Hoch in den Bergen aufgewachsen: große Lunge, ruhiges Herz. Wenn der Sauerstoff knapp wird, atmet er leichter als alle.'
    ),
    rarity: 'rare', weight: 4, gender: 'male', age_min: 25, age_max: 45, orientation: 'heterosexual',
  },
  {
    code: 'male_ambidextrous',
    name: L('Чоловік, бісексуальний, амбідекстр', 'Man, bisexual, ambidextrous', 'Mann, bisexuell, beidhändig'),
    description: L(
      'Однаково вправний обома руками: тримає ліхтар і крутить гайку водночас.',
      'Equally skilled with both hands: holds the torch and turns the nut at the same time.',
      'Mit beiden Händen gleich geschickt: hält die Lampe und dreht zugleich die Mutter fest.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 23, age_max: 42, orientation: 'bisexual',
  },
  {
    code: 'male_teen_youngest',
    name: L('Хлопець-підліток, гетеросексуальний, 14–15 років', 'Teenage boy, heterosexual, 14–15', 'Jugendlicher, heterosexuell, 14–15 Jahre'),
    description: L(
      'Наймолодший у бункері: росте щодня, їсть за трьох і знає, як працює кожна гаджетна дрібниця.',
      'The youngest in the bunker: grows every day, eats for three and knows how every gadget works.',
      'Der Jüngste im Bunker: wächst jeden Tag, isst für drei und weiß, wie jedes Gerät funktioniert.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 14, age_max: 15, orientation: 'heterosexual',
  },
  {
    code: 'female_teen_youngest',
    name: L('Дівчина-підліток, гетеросексуальна, 14–15 років', 'Teenage girl, heterosexual, 14–15', 'Jugendliche, heterosexuell, 14–15 Jahre'),
    description: L(
      'Найменша, але найпильніша: чує те, що дорослі пропускають повз вуха. Колись стане матір’ю нового світу.',
      'The smallest but the most alert: hears what adults let slip by. One day she may become a mother of the new world.',
      'Die Kleinste, aber die Aufmerksamste: hört, was Erwachsene überhören. Eines Tages wird sie vielleicht Mutter der neuen Welt.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 14, age_max: 15, orientation: 'heterosexual',
  },
  {
    code: 'male_student',
    name: L('Чоловік, гетеросексуальний, першокурсник', 'Man, heterosexual, first-year student', 'Mann, heterosexuell, Erstsemester'),
    description: L(
      'Ще вчора жив на локшині швидкого приготування. У бункері йому навіть подобається.',
      'Until yesterday he lived on instant noodles. He actually rather likes the bunker.',
      'Hat bis gestern von Instantnudeln gelebt. Der Bunker gefällt ihm eigentlich ganz gut.'
    ),
    rarity: 'common', weight: 8, gender: 'male', age_min: 17, age_max: 20, orientation: 'heterosexual',
  },
  {
    code: 'female_student',
    name: L('Жінка, гетеросексуальна, студентка', 'Woman, heterosexual, university student', 'Frau, heterosexuell, Studentin'),
    description: L(
      'Молода, сповнена сил і амбіцій. Сесію скасувала катастрофа — це єдиний плюс.',
      'Young, full of energy and ambition. The disaster cancelled her exams — the only upside.',
      'Jung, voller Kraft und Ehrgeiz. Die Katastrophe hat ihre Prüfungen abgesagt — der einzige Vorteil.'
    ),
    rarity: 'common', weight: 8, gender: 'female', age_min: 18, age_max: 23, orientation: 'heterosexual',
  },
  {
    code: 'male_midlife_crisis',
    name: L('Чоловік, гетеросексуальний, криза середнього віку', 'Man, heterosexual, midlife crisis', 'Mann, heterosexuell, Midlife-Crisis'),
    description: L(
      'Щойно купив мотоцикл і зробив татуювання. Апокаліпсис сприйняв як шанс почати все спочатку.',
      'Just bought a motorbike and got a tattoo. Sees the apocalypse as a chance to start over.',
      'Hat sich gerade ein Motorrad gekauft und tätowieren lassen. Sieht die Apokalypse als Chance für einen Neuanfang.'
    ),
    rarity: 'common', weight: 7, gender: 'male', age_min: 42, age_max: 50, orientation: 'heterosexual',
  },
  {
    code: 'female_ivf_hopeful',
    name: L('Жінка, гетеросексуальна, після курсу ЕКЗ', 'Woman, heterosexual, after IVF treatment', 'Frau, heterosexuell, nach künstlicher Befruchtung'),
    description: L(
      'Роки лікування нарешті дали результат: лікарі кажуть, що шанси завагітніти зараз найвищі.',
      'Years of treatment finally paid off: doctors say her chances of conceiving are now at their highest.',
      'Jahrelange Behandlung hat sich gelohnt: Die Ärzte sagen, ihre Chancen auf eine Schwangerschaft sind jetzt am höchsten.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'female', age_min: 34, age_max: 42, orientation: 'heterosexual',
  },
  {
    code: 'male_gay_middle',
    name: L('Чоловік, гомосексуальний, середнього віку', 'Man, homosexual, middle-aged', 'Mann, homosexuell, mittleren Alters'),
    description: L(
      'Досвідчений, іронічний і стійкий: йому вже доводилося виживати у ворожому середовищі.',
      'Experienced, ironic and resilient: he has had to survive in a hostile environment before.',
      'Erfahren, ironisch und zäh: Er musste schon früher in einer feindseligen Umgebung überleben.'
    ),
    rarity: 'common', weight: 5, gender: 'male', age_min: 46, age_max: 60, orientation: 'homosexual',
  },
  {
    code: 'male_gay_senior',
    name: L('Чоловік, гомосексуальний, літній', 'Man, homosexual, elderly', 'Mann, homosexuell, älter'),
    description: L(
      'Елегантний навіть у ватнику. Розповідає історії так, що забуваєш про голод.',
      'Elegant even in a padded jacket. Tells stories so well you forget you’re hungry.',
      'Elegant selbst in einer Steppjacke. Erzählt Geschichten so, dass man den Hunger vergisst.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'male', age_min: 61, age_max: 76, orientation: 'homosexual',
  },
  {
    code: 'female_lesbian_middle',
    name: L('Жінка, гомосексуальна, середнього віку', 'Woman, homosexual, middle-aged', 'Frau, homosexuell, mittleren Alters'),
    description: L(
      'Прямолінійна, практична й не терпить драм. Першою береться за важку роботу.',
      'Straightforward, practical and intolerant of drama. First to take on the heavy work.',
      'Direkt, praktisch und allergisch gegen Drama. Packt als Erste schwere Arbeit an.'
    ),
    rarity: 'common', weight: 5, gender: 'female', age_min: 46, age_max: 60, orientation: 'homosexual',
  },
  {
    code: 'female_lesbian_senior',
    name: L('Жінка, гомосексуальна, літня', 'Woman, homosexual, elderly', 'Frau, homosexuell, älter'),
    description: L(
      'Колишня альпіністка з сивим їжачком. Досі може обійти молодь на марш-кидку.',
      'A former mountaineer with a grey crew cut. Can still outpace the youngsters on a forced march.',
      'Ehemalige Bergsteigerin mit grauem Kurzhaarschnitt. Hängt auf einem Gewaltmarsch immer noch die Jungen ab.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'female', age_min: 61, age_max: 76, orientation: 'homosexual',
  },
  {
    code: 'male_bi_young',
    name: L('Чоловік, бісексуальний, молодий', 'Man, bisexual, young', 'Mann, bisexuell, jung'),
    description: L(
      'Чарівний і товариський, легко знаходить друзів — і так само легко наживає ревнивців.',
      'Charming and sociable, makes friends easily — and jealous rivals just as easily.',
      'Charmant und gesellig, findet leicht Freunde — und ebenso leicht eifersüchtige Rivalen.'
    ),
    rarity: 'common', weight: 6, gender: 'male', age_min: 18, age_max: 29, orientation: 'bisexual',
  },
  {
    code: 'male_bi_middle',
    name: L('Чоловік, бісексуальний, середнього віку', 'Man, bisexual, middle-aged', 'Mann, bisexuell, mittleren Alters'),
    description: L(
      'Двічі розлучений, тричі закоханий. Вміє миритися з будь-ким — це в бункері безцінно.',
      'Divorced twice, in love three times. Can make peace with anyone — priceless in a bunker.',
      'Zweimal geschieden, dreimal verliebt. Kann sich mit jedem versöhnen — im Bunker unbezahlbar.'
    ),
    rarity: 'common', weight: 5, gender: 'male', age_min: 46, age_max: 60, orientation: 'bisexual',
  },
  {
    code: 'female_bi_adult',
    name: L('Жінка, бісексуальна, зріла', 'Woman, bisexual, adult', 'Frau, bisexuell, erwachsen'),
    description: L(
      'Упевнена в собі й відкрита до людей. Може мати дітей і точно знає, чого хоче від життя.',
      'Self-confident and open to people. Can have children and knows exactly what she wants from life.',
      'Selbstbewusst und offen für Menschen. Kann Kinder bekommen und weiß genau, was sie vom Leben will.'
    ),
    rarity: 'common', weight: 6, gender: 'female', age_min: 30, age_max: 45, orientation: 'bisexual',
  },
  {
    code: 'female_bi_middle',
    name: L('Жінка, бісексуальна, середнього віку', 'Woman, bisexual, middle-aged', 'Frau, bisexuell, mittleren Alters'),
    description: L(
      'Мудра, з гострим язиком і добрим серцем. Розрулить будь-яку сварку за кухлем чаю.',
      'Wise, sharp-tongued and kind-hearted. Can settle any quarrel over a mug of tea.',
      'Klug, schlagfertig und gutherzig. Schlichtet jeden Streit bei einer Tasse Tee.'
    ),
    rarity: 'common', weight: 5, gender: 'female', age_min: 46, age_max: 62, orientation: 'bisexual',
  },
  {
    code: 'male_pan_young',
    name: L('Чоловік, пансексуальний, молодий', 'Man, pansexual, young', 'Mann, pansexuell, jung'),
    description: L(
      'Закохується в людей, а не в стать. Романтик, який пише вірші на стінах бункера.',
      'Falls for people, not genders. A romantic who writes poems on the bunker walls.',
      'Verliebt sich in Menschen, nicht in Geschlechter. Ein Romantiker, der Gedichte an die Bunkerwände schreibt.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 18, age_max: 29, orientation: 'pansexual',
  },
  {
    code: 'male_pan_adult',
    name: L('Чоловік, пансексуальний, зрілий', 'Man, pansexual, adult', 'Mann, pansexuell, erwachsen'),
    description: L(
      'Легкий у спілкуванні й позбавлений упереджень. Із ним комфортно навіть найзамкнутішим.',
      'Easy-going and free of prejudice. Even the most withdrawn people feel comfortable around him.',
      'Umgänglich und frei von Vorurteilen. Selbst die Verschlossensten fühlen sich bei ihm wohl.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'male', age_min: 30, age_max: 45, orientation: 'pansexual',
  },
  {
    code: 'female_pan_young',
    name: L('Жінка, пансексуальна, молода', 'Woman, pansexual, young', 'Frau, pansexuell, jung'),
    description: L(
      'Яскрава, весела й безстрашна. Може народити дітей і готова до будь-яких пригод.',
      'Bright, cheerful and fearless. Can bear children and is up for any adventure.',
      'Strahlend, fröhlich und furchtlos. Kann Kinder bekommen und ist für jedes Abenteuer zu haben.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 18, age_max: 29, orientation: 'pansexual',
  },
  {
    code: 'female_pan_adult',
    name: L('Жінка, пансексуальна, зріла', 'Woman, pansexual, adult', 'Frau, pansexuell, erwachsen'),
    description: L(
      'Бачить у кожному людину, а не ярлик. Її емпатія гасить конфлікти раніше, ніж вони спалахнуть.',
      'Sees a person in everyone, not a label. Her empathy puts out conflicts before they flare up.',
      'Sieht in jedem den Menschen, nicht das Etikett. Ihre Empathie löscht Konflikte, bevor sie auflodern.'
    ),
    rarity: 'uncommon', weight: 5, gender: 'female', age_min: 30, age_max: 45, orientation: 'pansexual',
  },
  {
    code: 'male_asexual_young',
    name: L('Чоловік, асексуальний, молодий', 'Man, asexual, young', 'Mann, asexuell, jung'),
    description: L(
      'Романтика його не цікавить — цікавлять схеми, механізми й тиша. Конфліктів через ревнощі не буде.',
      'Romance doesn’t interest him — circuits, mechanisms and silence do. No jealousy dramas guaranteed.',
      'Romantik interessiert ihn nicht — Schaltpläne, Mechanik und Ruhe schon. Eifersuchtsdramen ausgeschlossen.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'male', age_min: 18, age_max: 26, orientation: 'asexual',
  },
  {
    code: 'male_old_bachelor',
    name: L('Чоловік, асексуальний, старий холостяк', 'Man, asexual, old bachelor', 'Mann, asexuell, alter Junggeselle'),
    description: L(
      'Усе життя прожив сам і має свої звички. Порядок у його кутку — ідеальний, а терпіння до сусідів — ні.',
      'Has lived alone all his life and has his habits. His corner is spotless; his patience with neighbours is not.',
      'Hat sein Leben lang allein gelebt und hat seine Gewohnheiten. Seine Ecke ist blitzblank, seine Geduld mit Nachbarn nicht.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'male', age_min: 68, age_max: 84, orientation: 'asexual',
  },
  {
    code: 'female_asexual_senior',
    name: L('Жінка, асексуальна, літня', 'Woman, asexual, elderly', 'Frau, asexuell, älter'),
    description: L(
      'Колишня монахиня-бібліотекарка. Спокійна, точна й пам’ятає все, що колись прочитала.',
      'A former nun and librarian. Calm, precise, and remembers everything she has ever read.',
      'Ehemalige Nonne und Bibliothekarin. Ruhig, präzise und erinnert sich an alles, was sie je gelesen hat.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'female', age_min: 60, age_max: 75, orientation: 'asexual',
  },
  {
    code: 'nonbinary_asexual',
    name: L('Небінарна особа, асексуальна', 'Non-binary person, asexual', 'Nichtbinäre Person, asexuell'),
    description: L(
      'Поза стереотипами й романтичними інтригами. Повністю зосереджена на тому, щоб усі вижили.',
      'Outside stereotypes and romantic intrigue. Completely focused on keeping everyone alive.',
      'Jenseits von Klischees und romantischen Intrigen. Voll darauf konzentriert, dass alle überleben.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'nonbinary', age_min: 22, age_max: 40, orientation: 'asexual',
  },
  {
    code: 'nonbinary_teen',
    name: L('Небінарний підліток, бісексуальний', 'Non-binary teenager, bisexual', 'Nichtbinäre jugendliche Person, bisexuell'),
    description: L(
      'Шістнадцять років, фарбоване волосся й гострий розум. Вчиться всьому вдвічі швидше за дорослих.',
      'Sixteen, dyed hair and a sharp mind. Learns everything twice as fast as the adults.',
      'Sechzehn, gefärbte Haare und ein scharfer Verstand. Lernt alles doppelt so schnell wie die Erwachsenen.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'nonbinary', age_min: 16, age_max: 17, orientation: 'bisexual',
  },
  {
    code: 'nonbinary_bi_middle',
    name: L('Небінарна особа, бісексуальна, середнього віку', 'Non-binary person, bisexual, middle-aged', 'Nichtbinäre Person, bisexuell, mittleren Alters'),
    description: L(
      'Пройшла довгий шлях до себе, тому вміє слухати й не судити. Тримає групу разом.',
      'Has come a long way to find themselves, so they know how to listen without judging. Holds the group together.',
      'Hat einen langen Weg zu sich selbst hinter sich, kann daher zuhören, ohne zu urteilen. Hält die Gruppe zusammen.'
    ),
    rarity: 'uncommon', weight: 4, gender: 'nonbinary', age_min: 46, age_max: 60, orientation: 'bisexual',
  },
  {
    code: 'nonbinary_pan_senior',
    name: L('Небінарна особа, пансексуальна, літня', 'Non-binary person, pansexual, elderly', 'Nichtbinäre Person, pansexuell, älter'),
    description: L(
      'Колишній хіпі з купою історій про сімдесяті. Медитує й не панікує ніколи.',
      'An old hippie with a pile of stories about the seventies. Meditates and never panics.',
      'Ein Alt-Hippie mit unzähligen Geschichten aus den Siebzigern. Meditiert und gerät nie in Panik.'
    ),
    rarity: 'rare', weight: 3, gender: 'nonbinary', age_min: 62, age_max: 78, orientation: 'pansexual',
  },
];
