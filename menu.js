// Demo menu for «كافيه النيل» — plausible Egyptian café/restaurant, prices in EGP.
module.exports = {
  venue: { name: 'كافيه النيل', tagline: 'مطعم وكافيه مصري' },
  sections: [
    {
      id: 'fatar', name: 'الفطار',
      items: [
        { id: 'f1', name: 'فول مدمس بالسمنة', desc: 'طماطم، كمون، زيت حار، عيش بلدي', price: 35 },
        { id: 'f2', name: 'طعمية (4 حبات)', desc: 'مقرمشة من برّه وطرية من جوّه', price: 20 },
        { id: 'f3', name: 'شكشوكة بالبيض', desc: 'بيضتين على طماطم وفلفل', price: 55 },
        { id: 'f4', name: 'جبنة قديمة بالزيتون', desc: 'مع عيش بلدي سخن', price: 45 }
      ]
    },
    {
      id: 'sandwiches', name: 'ساندويتشات',
      items: [
        { id: 's1', name: 'ساندويتش كبدة إسكندراني', desc: 'فلفل أخضر وليمون', price: 60 },
        { id: 's2', name: 'ساندويتش فراخ مشوي', desc: 'صدور فراخ، تومية، مخلل', price: 75 },
        { id: 's3', name: 'ساندويتش بسطرمة بالجبنة', desc: 'بسطرمة وجبنة رومي', price: 70 },
        { id: 's4', name: 'ساندويتش فلافل', desc: 'طحينة وسلطة بلدي', price: 25 }
      ]
    },
    {
      id: 'mains', name: 'أطباق رئيسية',
      items: [
        { id: 'm1', name: 'كبسة فراخ', desc: 'نص فرخة على رز بسمتي', price: 120 },
        { id: 'm2', name: 'ملوخية بالفراخ', desc: 'مع رز أبيض وسلطة', price: 95 },
        { id: 'm3', name: 'بامية باللحمة', desc: 'لحمة ضاني وطماطم', price: 130 },
        { id: 'm4', name: 'مكرونة بشاميل', desc: 'لحمة مفرومة وجبنة', price: 85 },
        { id: 'm5', name: 'كفتة مشوية', desc: 'مع رز وخضار سوتيه', price: 140 }
      ]
    },
    {
      id: 'hot', name: 'مشروبات ساخنة',
      items: [
        { id: 'h1', name: 'شاي كشري', desc: 'براد صغير', price: 15 },
        { id: 'h2', name: 'شاي بالنعناع', desc: 'نعناع طازة', price: 18 },
        { id: 'h3', name: 'قهوة تركي', desc: 'مظبوطة أو سادة', price: 25 },
        { id: 'h4', name: 'نسكافيه باللبن', desc: 'لبن سخن ورغوة', price: 40 }
      ]
    },
    {
      id: 'cold', name: 'مشروبات باردة',
      items: [
        { id: 'c1', name: 'عصير قصب', desc: 'كوباية كبيرة', price: 25 },
        { id: 'c2', name: 'ليمون بالنعناع', desc: 'طازة ومثلج', price: 35 },
        { id: 'c3', name: 'مانجا فريش', desc: 'موسم', price: 55 }
      ]
    },
    {
      id: 'sweets', name: 'حلويات',
      items: [
        { id: 'w1', name: 'أم علي', desc: 'بالمكسرات والقشطة', price: 55 },
        { id: 'w2', name: 'رز بلبن', desc: 'بالقرفة', price: 30 }
      ]
    }
  ]
};
