// Synthetic, read-only cards for the offline workspace only.
export function shareExample(){
  return {schema:1,reviewer:'小满',group:'周末手作社',recipient:'小禾',canApprove:false,cards:[
    {ref:'4'.repeat(64),version:'ef05954d85ca439b',active:true,approved:false,contributors:2,
      text:'纸飞机在屋里绕了半圈，稳稳停在窗台的花盆里。大家决定给它发一张飞行执照。',
      until:Date.parse('2026-12-26T10:00:00+08:00'),own:[Date.parse('2026-12-25T15:12:00+08:00')]},
    {ref:'5'.repeat(64),version:'89315df220d64bb1',active:false,approved:true,contributors:1,
      text:'一只折纸小鲸鱼被装进了玻璃瓶，海面是半瓶蓝色的水。',
      until:Date.parse('2026-12-26T12:30:00+08:00'),own:[Date.parse('2026-12-25T16:26:00+08:00')]}
  ]}
}
