import {test} from 'node:test';
import assert from 'node:assert/strict';
import {salaryReview,contributionReview,paymentIndex} from '../src/modules/insurance/contributionReview.ts';
import {hrIntent,similarCandidates,cvSearch} from '../src/modules/hr/hrTools.ts';

const row={month:'2026-01',employeeCode:'NV1',employeeSocial:80,employeeHealth:15,employeeUnemployment:10,employerSocial:175,employerHealth:30,employerUnemployment:10,insuranceDeduction:105,status:'Đã chi trả',netSalary:900};
const voucher={type:'Chi',category:'Nộp bảo hiểm',key:'a',code:'PC1',sourceDocument:'insurance:2026-01',status:'Đã hoàn thành',amount:320,
  journalLines:[{debitAccount:'TK 3383',amount:255},{debitAccount:'3384',amount:45},{debitAccount:'3386',amount:20}]};
const review=(payments,rows=[row])=>contributionReview(rows,payments).summaries[0];
test('Chi lương không tất toán bảo hiểm',()=>{
  assert.equal(review([]).balanceOwed,320);
  assert.equal(review(null).paidAmount,null);
  assert.equal(review([voucher,voucher]).paidAmount,320);
  assert.equal(review([voucher]).c12Status,'Chưa xác minh C12');
});
test('Không tính phiếu thu, phiếu hủy hay sai loại',()=>{
  for(const delta of [{type:'Thu'},{status:'Đã hủy'},{category:'Chi lương'}])assert.equal(review([{...voucher,...delta}]).paidAmount,0);
});
test('Đúng kỳ, đúng phân bổ, không bù chéo',()=>{
  const partial={...voucher,amount:255,journalLines:voucher.journalLines.slice(0,1)};
  assert.equal(review([partial]).balanceOwed,65);
  const wrong={...voucher,journalLines:[{debitAccount:'3383',amount:320}]};
  assert.equal(review([wrong]).balanceOwed,65);
  assert.equal(review([wrong]).surplus,65);
  assert.equal(review([{...voucher,amount:321}]).paidAmount,null);
  assert.equal(review([voucher],[]).totalPayable,null);
});
test('Phiếu cũ, kỳ mâu thuẫn và giao năm',()=>{
  const old={...voucher,sourceDocument:'',note:'Nộp bảo hiểm kỳ 01/2026; mã PC1'};
  assert.equal(review([old]).balanceOwed,0);
  assert.deepEqual(paymentIndex([{...old,sourceDocument:'insurance:2025-12'}]).unmatched,['PC1']);
  assert.equal(review([],[{...row,month:'12/2025'},row]).period,'01/2026');
});
test('Trùng mã hoặc thiếu chi tiết không quy thành 0',()=>{
  for(const items of [[row,{...row,employeeCode:' nv1 '}],[{...row,employeeHealth:undefined}],[{...row,insuranceDeduction:99}]]){
    assert.equal(review([],items).totalPayable,null);
    assert.ok(salaryReview(items).issues.length);
  }
  assert.equal(salaryReview([row,{...row,employeeCode:'NV2',status:'Chưa chi trả'}]).outstanding,900);
});
test('Kho CV nhận diện liên hệ cùng vị trí và tìm không dấu',()=>{
  const c={key:'1',jobKey:'A',name:'Đỗ Sơn',phone:'+84 912 345 678'};
  assert.ok(cvSearch(c,'do son'));
  assert.deepEqual([...similarCandidates([c,{...c,key:'2',phone:'0912345678'},{...c,key:'3',jobKey:'B'}])],['1','2']);
});
test('Vico chỉ mở màn hình với yêu cầu rõ ràng',()=>{
  assert.equal(hrIntent('Vico, mở bảng lương giúp mình'),'calculate');
  assert.equal(hrIntent('xem CV'),'cv');
  assert.equal(hrIntent('mở BHXH'),'contributions');
  for(const s of ['chi lương cho tất cả','mở CV rồi xóa','gửi CV','duyệt bảng lương','mở bảng lương và chuyển khoản'])assert.equal(hrIntent(s),null);
});
