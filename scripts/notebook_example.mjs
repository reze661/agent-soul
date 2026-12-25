// Synthetic, read-only data shared by the two file:// demonstrations.
// Keep independent from the editable journal and every shipped client.
export function notebookExample(){
  return {
    impact(ref){
      const group=ref!=='c'.repeat(64)
      const related=group?[ref==='a'.repeat(64)?'b'.repeat(64):'a'.repeat(64)]:[]
      return {schema:1,ref,related,unlisted:false,legacy:{configured:true,diary:1,people:1},
        counts:{facts:group?2:1,quotes:group?4:1,plans:group?1:0,closedPlans:0,expressions:group?1:0,minds:group?1:0}}
    },
    notebook:{schema:2,today:'2026-12-25',offsetMinutes:480,truncated:false,
      diary:[{day:'2026-12-24',at:Date.parse('2026-12-25T00:10:00+08:00'),
        text:'傍晚，他说：“窗边的薄荷今天长出了四片新叶。”原来他每天早上都要去看看，今天终于等到了。'}],
      people:[{text:'他喜欢照料植物。说起窗台上的小事时，连新叶有几片也记得很清楚。',at:Date.parse('2026-12-24T20:00:00+08:00')}],
      memories:[{ref:'a'.repeat(64),text:'窗边的薄荷今天长出了四片新叶',at:Date.parse('2026-12-24T17:45:00+08:00'),source:'native'},
        {ref:'b'.repeat(64),text:'我每天早上都会去看看薄荷',at:Date.parse('2026-12-24T17:45:00+08:00'),source:'native'},
        {ref:'c'.repeat(64),text:'给薄荷换了个陶盆',at:Date.parse('2026-12-21T10:20:00+08:00'),source:'migration'}]},
  }
}
