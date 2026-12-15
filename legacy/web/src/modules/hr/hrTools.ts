export const hrPages = {
  calculate:'Bảng lương', accounting:'Hạch toán lương', disburse:'Chi lương', insurance:'Chi bảo hiểm',
  contributions:'Đối chiếu BHXH', labor:'Lao động', adjustments:'Điều chỉnh', regimes:'Chế độ',
  overview:'Tổng quan bảo hiểm', expenses:'Chi chế độ', voluntary:'BHXH tự nguyện', card:'Thẻ BHYT',
  jobs:'Tuyển dụng', cv:'Kho CV',
};
export type HrPage = keyof typeof hrPages;
export const fold = (text:string)=>text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').trim().replace(/\s+/g,' ');
export function hrIntent(text:string):HrPage | null {
  const match = /^(?:vico[, ]+)?(?:mo|xem|hien thi) (.+?)(?: giup (?:toi|minh))?[.!?]*$/.exec(fold(text));
  if (!match) return null;
  const aliases = new Map<string,HrPage>([['bhxh','contributions'],['bao hiem xa hoi','contributions'],['cv','cv'],['ho so ung vien','cv'],['tien luong','calculate']]);
  return aliases.get(match[1]) || (Object.keys(hrPages) as HrPage[]).find(k=>fold(hrPages[k])===match[1]) || null;
}
type Candidate = {key:string,jobKey:string,email?:string,phone?:string,name:string,cvFileName?:string,source?:string};
export const cvSearch = (c:Candidate,query:string)=>fold([c.name,c.email,c.phone,c.source,c.cvFileName].join(' ')).includes(fold(query));
export function similarCandidates(rows:Candidate[]) {
  const first = new Map<string,string>();
  const matches = new Set<string>();
  for (const c of rows) {
    if (!c.jobKey) continue;
    const phone = (c.phone||'').replace(/[^0-9]/g,'').replace(/^84(?=\d{9}$)/,'0');
    for (const [kind,value] of [['mail',c.email?.trim().toLowerCase()],['tel',phone]]) {
      if (!value) continue;
      const id = JSON.stringify([c.jobKey,kind,value]);
      const other = first.get(id);
      if (other && other!==c.key) { matches.add(other); matches.add(c.key); }
      else first.set(id,c.key);
    }
  }
  return matches;
}
