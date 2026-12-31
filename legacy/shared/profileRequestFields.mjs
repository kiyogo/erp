export const SECTION_DETAILED_OPTIONS = [
  {
    key: 'Thông tin cơ bản',
    label: 'Thông tin cơ bản',
    desc: 'Họ tên, ngày sinh, giới tính, quê quán, dân tộc, tôn giáo...',
    fields: [
      { key: 'code', label: 'Mã nhân viên' },
      { key: 'name', label: 'Họ và tên' },
      { key: 'middleLastName', label: 'Họ và đệm' },
      { key: 'firstName', label: 'Tên' },
      { key: 'nickname', label: 'Tên gọi khác' },
      { key: 'gender', label: 'Giới tính' },
      { key: 'birthDate', label: 'Ngày sinh' },
      { key: 'maritalStatus', label: 'Tình trạng hôn nhân' },
      { key: 'taxCode', label: 'Mã số thuế cá nhân' },
      { key: 'ethnicity', label: 'Dân tộc' },
      { key: 'religion', label: 'Tôn giáo' },
      { key: 'birthPlace', label: 'Nơi sinh' },
      { key: 'originPlace', label: 'Nguyên quán' },
      { key: 'nationality', label: 'Quốc tịch' },
      { key: 'sexualOrientation', label: 'Xu hướng tính dục' },
      { key: 'selfBackground', label: 'Bản thân' },
      { key: 'familyBackground', label: 'Gia đình' },
      { key: 'avatar', label: 'Ảnh đại diện' },
    ],
  },
  {
    key: 'CMND / Thẻ căn cước',
    label: 'CMND / Thẻ căn cước',
    desc: 'Số CCCD/CMND, ngày cấp, nơi cấp, hộ chiếu, ảnh chụp 2 mặt...',
    fields: [
      { key: 'docType', label: 'Loại giấy tờ' },
      { key: 'docNumber', label: 'Số giấy tờ' },
      { key: 'docIssueDate', label: 'Ngày cấp giấy tờ' },
      { key: 'docIssuePlace', label: 'Nơi cấp giấy tờ' },
      { key: 'docExpiryDate', label: 'Ngày hết hạn giấy tờ' },
      { key: 'passportNumber', label: 'Số hộ chiếu' },
      { key: 'passportIssueDate', label: 'Ngày cấp hộ chiếu' },
      { key: 'passportIssuePlace', label: 'Nơi cấp hộ chiếu' },
      { key: 'passportExpiryDate', label: 'Ngày hết hạn hộ chiếu' },
      { key: 'frontCccd', label: 'Ảnh CCCD mặt trước' },
      { key: 'backCccd', label: 'Ảnh CCCD mặt sau' },
    ],
  },
  {
    key: 'Trình độ học vấn & Bằng cấp',
    label: 'Trình độ học vấn & Bằng cấp',
    desc: 'Trình độ văn hóa, đào tạo, chuyên ngành, năm tốt nghiệp...',
    fields: [
      { key: 'educationLevel', label: 'Trình độ văn hóa' },
      { key: 'trainingLevel', label: 'Trình độ đào tạo' },
      { key: 'major', label: 'Chuyên ngành' },
      { key: 'trainingPlace', label: 'Nơi đào tạo' },
      { key: 'graduationYear', label: 'Năm tốt nghiệp' },
      { key: 'degreeRank', label: 'Xếp loại' },
      { key: 'faculty', label: 'Khoa đào tạo' },
      { key: 'certificates', label: 'Chứng chỉ / Văn bằng khác' },
    ],
  },
  {
    key: 'Thông tin liên hệ & Địa chỉ',
    label: 'Thông tin liên hệ & Địa chỉ',
    desc: 'Điện thoại, email cá nhân, Skype, thường trú, tạm trú...',
    fields: [
      { key: 'mobilePhone', label: 'Điện thoại di động' },
      { key: 'accountEmail', label: 'Email tài khoản' },
      { key: 'personalEmail', label: 'Email cá nhân' },
      { key: 'otherEmail', label: 'Email khác' },
      { key: 'workPhone', label: 'Điện thoại cơ quan' },
      { key: 'homePhone', label: 'Điện thoại nhà riêng' },
      { key: 'otherPhone', label: 'Điện thoại khác' },
      { key: 'skype', label: 'Skype' },
      { key: 'facebook', label: 'Facebook' },
      { key: 'permanentCountry', label: 'Hộ khẩu: Quốc gia' },
      { key: 'permanentProvince', label: 'Hộ khẩu: Tỉnh / Thành' },
      { key: 'permanentDistrict', label: 'Hộ khẩu: Quận / Huyện' },
      { key: 'permanentWard', label: 'Hộ khẩu: Phường / Xã' },
      { key: 'permanentAddress', label: 'Hộ khẩu: Địa chỉ cụ thể' },
      { key: 'currentCountry', label: 'Tạm trú: Quốc gia' },
      { key: 'currentProvince', label: 'Tạm trú: Tỉnh / Thành' },
      { key: 'currentDistrict', label: 'Tạm trú: Quận / Huyện' },
      { key: 'currentWard', label: 'Tạm trú: Phường / Xã' },
      { key: 'currentAddress', label: 'Tạm trú: Chỗ ở hiện nay' },
      { key: 'emergencyContact', label: 'Thông tin liên hệ khẩn cấp' },
    ],
  },
  {
    key: 'Thông tin công việc',
    label: 'Thông tin công việc',
    desc: 'Phòng ban, chức vụ, vị trí việc làm, quản lý trực tiếp...',
    fields: [
      { key: 'organizationUnit', label: 'Đơn vị công tác' },
      { key: 'department', label: 'Phòng ban' },
      { key: 'position', label: 'Chức danh' },
      { key: 'jobTitle', label: 'Vị trí việc làm' },
      { key: 'contractType', label: 'Loại hợp đồng' },
      { key: 'joinDate', label: 'Ngày vào làm' },
      { key: 'officialDate', label: 'Ngày chính thức' },
      { key: 'directManager', label: 'Quản lý trực tiếp' },
      { key: 'workLocation', label: 'Địa điểm làm việc' },
      { key: 'workShift', label: 'Ca làm việc' },
    ],
  },
  {
    key: 'Thông tin gia đình',
    label: 'Thông tin gia đình',
    desc: 'Thành phần gia đình, chủ hộ, danh sách người thân...',
    fields: [
      { key: 'familyBackground', label: 'Thành phần gia đình' },
      { key: 'selfBackground', label: 'Thành phần bản thân' },
      { key: 'householdNumber', label: 'Số sổ hộ khẩu' },
      { key: 'householdCode', label: 'Mã số hộ gia đình' },
      { key: 'relatives', label: 'Danh sách người thân' },
    ],
  },
  {
    key: 'Chính trị, quân sự, y tế',
    label: 'Chính trị, quân sự, y tế',
    desc: 'Đoàn viên, Đảng viên, nghĩa vụ quân sự, chiều cao, cân nặng...',
    fields: [
      { key: 'isYouthUnion', label: 'Là Đoàn viên' },
      { key: 'youthUnionDate', label: 'Ngày vào Đoàn' },
      { key: 'youthUnionPlace', label: 'Nơi vào Đoàn' },
      { key: 'isPartyMember', label: 'Là Đảng viên' },
      { key: 'partyJoinDate', label: 'Ngày vào Đảng' },
      { key: 'partyOfficialDate', label: 'Ngày chính thức Đảng' },
      { key: 'partyJoinPlace', label: 'Nơi vào Đảng' },
      { key: 'partyCardNumber', label: 'Số thẻ Đảng' },
      { key: 'partyPosition', label: 'Chức vụ Đảng' },
      { key: 'militaryService', label: 'Nghĩa vụ quân sự' },
      { key: 'healthStatus', label: 'Tình trạng sức khỏe' },
      { key: 'bloodGroup', label: 'Nhóm máu' },
      { key: 'height', label: 'Chiều cao' },
      { key: 'weight', label: 'Cân nặng' },
    ],
  },
  {
    key: 'Số đo & Kích cỡ trang phục',
    label: 'Số đo trang phục',
    desc: 'Size áo, quần, zuýp, bảo hộ và số đo may đo 3 vòng...',
    fields: [
      { key: 'tailoringGender', label: 'Giới tính may đo' },
      { key: 'height', label: 'Chiều cao' },
      { key: 'weight', label: 'Cân nặng' },
      { key: 'shirtLetter', label: 'Cỡ áo' },
      { key: 'pantsLetter', label: 'Cỡ quần/váy' },
      { key: 'ppeLetter', label: 'Cỡ bảo hộ / Giày' },
      { key: 'chest', label: 'Số đo Vòng 1' },
      { key: 'waist', label: 'Số đo Vòng 2' },
      { key: 'butt', label: 'Số đo Vòng 3' },
      { key: 'shoulder', label: 'Rộng vai' },
      { key: 'arm', label: 'Dài tay' },
      { key: 'pants', label: 'Dài quần / váy' },
      { key: 'neck', label: 'Vòng cổ' },
      { key: 'thigh', label: 'Vòng đùi' },
      { key: 'costumeNote', label: 'Ghi chú may đo' },
    ],
  },
  {
    key: 'Tài khoản đăng nhập & Mật khẩu',
    label: 'Tài khoản đăng nhập',
    desc: 'Email đăng nhập hệ thống, mật khẩu truy cập và mã PIN...',
    fields: [
      { key: 'username', label: 'Tên đăng nhập' },
      { key: 'accountEmail', label: 'Email tài khoản' },
      { key: 'password', label: 'Mật khẩu tài khoản' },
      { key: 'passkey', label: 'Mã PIN / Passkey' },
      { key: 'twoFactor', label: 'Xác thực 2 lớp (2FA)' },
    ],
  },
  {
    key: 'Tài chính & Tài khoản ngân hàng',
    label: 'Tài chính & Ngân hàng',
    desc: 'Mã số thuế, số BHXH, BHYT và tài khoản ngân hàng nhận lương...',
    fields: [
      { key: 'taxCode', label: 'Mã số thuế cá nhân' },
      { key: 'socialInsuranceNumber', label: 'Số sổ BHXH' },
      { key: 'socialInsuranceStatus', label: 'Trạng thái BHXH' },
      { key: 'bankAccounts', label: 'Tài khoản ngân hàng nhận lương' },
      { key: 'hospitalPlace', label: 'Bệnh viện KCB ban đầu' },
      { key: 'baseSalary', label: 'Lương cơ bản' },
      { key: 'salaryCoefficient', label: 'Hệ số lương' },
    ],
  },
  {
    key: 'Chữ ký số cá nhân',
    label: 'Chữ ký số cá nhân',
    desc: 'Chứng thư số điện tử và mẫu chữ ký số vẽ tay...',
    fields: [
      { key: 'digisigCert', label: 'Chứng thư số điện tử' },
      { key: 'digisigProvider', label: 'Nhà cung cấp chứng thư' },
      { key: 'digisigSerial', label: 'Số Serial chứng thư' },
      { key: 'digisigExpiry', label: 'Ngày hết hạn chứng thư' },
      { key: 'signatureImage', label: 'Mẫu chữ ký vẽ tay' },
    ],
  },
  {
    key: 'Lịch sử & Quá trình',
    label: 'Lịch sử & Quá trình',
    desc: 'Quá trình công tác nội bộ, tăng lương, khen thưởng & kỷ luật...',
    fields: [
      { key: 'workHistory', label: 'Quá trình công tác nội bộ' },
      { key: 'salaryHistory', label: 'Lịch sử điều chỉnh lương' },
      { key: 'rewardDiscipline', label: 'Khen thưởng & Kỷ luật' },
      { key: 'trainingHistory', label: 'Quá trình đào tạo / bồi dưỡng' },
    ],
  },
];

// Chỉ trường cá nhân đơn trị được cập nhật trực tiếp. Quyền tài khoản,
// nghiệp vụ nhân sự và danh sách có quy trình riêng chỉ được nhắc kiểm tra.
const reviewOnly = new Set([
  'code', 'name', 'accountEmail', 'certificates', 'emergencyContact', 'relatives',
  'bankAccounts', 'baseSalary', 'salaryCoefficient', 'socialInsuranceStatus',
  ...SECTION_DETAILED_OPTIONS.filter(s => ['Thông tin công việc', 'Tài khoản đăng nhập & Mật khẩu',
    'Chữ ký số cá nhân', 'Lịch sử & Quá trình'].includes(s.key)).flatMap(s => s.fields.map(f => f.key)),
]);
const profileKeys = {
  nickname: 'otherName', frontCccd: 'cardFrontUrl', backCccd: 'cardBackUrl',
  permanentCountry: 'hkttCountry', permanentProvince: 'hkttCity', permanentDistrict: 'hkttDistrict',
  permanentWard: 'hkttWard', permanentAddress: 'hkttAddress', currentCountry: 'resCountry',
  currentProvince: 'resCity', currentDistrict: 'resDistrict', currentWard: 'resWard', currentAddress: 'resAddress',
  householdNumber: 'hkttBookNumber', householdCode: 'hkttFamilyCode', militaryService: 'isMilitary',
  bloodGroup: 'bloodType', height: 'heightM', weight: 'weightKg', chest: 'chestCircumference',
  waist: 'waistCircumference', butt: 'hipCircumference', shoulder: 'shoulderWidth',
  arm: 'sleeveLength', pants: 'pantsLength', thigh: 'thighCircumference',
};

export function profileRequestFields(fields) {
  const selected = new Map();
  for (const section of SECTION_DETAILED_OPTIONS) {
    const keys = fields?.[section.key];
    if (!Array.isArray(keys)) continue;
    for (const { key, label } of section.fields) {
      if (!keys.includes(key) || selected.has(key)) continue;
      const target = profileKeys[key] || key;
      const kind = reviewOnly.has(key) ? 'review'
        : ['avatar', 'frontCccd', 'backCccd'].includes(key) ? 'image'
        : ['isPartyMember', 'isYouthUnion', 'isMilitary'].includes(target) ? 'boolean'
        : /Date$/.test(key) ? 'date' : /Email$/.test(key) ? 'email' : 'text';
      selected.set(key, { key, label, target, kind, section: section.label });
    }
  }
  return [...selected.values()];
}
