const FAMILY_NAMES = [
  "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng",
  "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý", "Đào", "Mai", "Cao", "Tạ", "Tô",
  "Châu", "Lâm", "Đinh", "Hà", "Lưu", "Trịnh", "Quách", "Thái", "Tăng", "Vương",
  "La", "Hứa", "Diệp", "Từ", "Chung", "Triệu", "Phùng", "Lương", "Tống", "Quan",
  "Ninh", "Mạc", "Khưu", "Quỳnh", "Kiều"
];

const NAME_PARTS = {
  male: {
    middle: ["Văn", "Hữu", "Đức", "Quốc", "Minh", "Hoàng", "Thanh", "Gia", "Quang", "Tuấn", "Nhật", "Trọng", "Đình", "Mạnh", "Xuân", "Tấn", "Thành", "Bảo", "Phúc", "Duy"],
    given: ["Minh", "Đạt", "Huy", "Khánh", "Tuấn", "Anh", "Khang", "Nam", "Long", "Phúc", "Bảo", "Dũng", "Thành", "Tâm", "Hưng", "Quân", "Thắng", "Hải", "Kiệt", "Hoàng", "Vinh", "Tùng", "Trí", "Sơn", "Lộc", "Thịnh", "Nghĩa", "Toàn", "Phong", "Trung", "Hiếu", "Cường", "Hào", "Tài", "Bình", "Nhân", "Khoa", "Thiện", "Nguyên", "Lâm"]
  },
  female: {
    middle: ["Thị", "Ngọc", "Thanh", "Thu", "Minh", "Hoàng", "Bảo", "Khánh", "Mỹ", "Thùy", "Diệu", "Phương", "Hồng", "Kim", "Mai", "Quỳnh"],
    given: ["Quỳnh", "Trang", "Vy", "Hân", "Linh", "Thảo", "Ngân", "Mai", "Nhi", "Trâm", "Phương", "Hương", "Ngọc", "Chi", "Diễm", "Tuyết", "Lan", "My", "Uyên", "An", "Yến", "Như", "Thư", "Hà", "Diệp", "Bích", "Hằng", "Loan", "Ánh", "Châu", "Thy", "Trúc", "Xuân", "Tâm", "Khánh", "Minh", "Thi", "Nhung", "Oanh", "Phượng"]
  }
};

/** Create stable, natural Vietnamese names for the catalog of generated ward accounts. */
export function createWardShipperNameMap(wards) {
  if (!Array.isArray(wards) || wards.length === 0) throw new TypeError("A non-empty ward catalog is required.");

  const orderedWards = [...wards].sort((left, right) => compareCodes(left.code, right.code));
  const step = findCoprimeStep(orderedWards.length);
  const offset = Math.floor(orderedWards.length * 0.173);
  const names = new Map();

  orderedWards.forEach((ward, index) => {
    const slot = (index * step + offset) % orderedWards.length;
    names.set(String(ward.code), nameAtSlot(slot));
  });

  return names;
}

export function nameAtSlot(slot) {
  const index = Math.max(0, Math.floor(Number(slot) || 0));
  const group = index % 2 === 0 ? NAME_PARTS.male : NAME_PARTS.female;
  const combination = Math.floor(index / 2);
  const familyIndex = combination % FAMILY_NAMES.length;
  const middleIndex = Math.floor(combination / FAMILY_NAMES.length) % group.middle.length;
  const givenIndex = Math.floor(combination / (FAMILY_NAMES.length * group.middle.length)) % group.given.length;
  return `${FAMILY_NAMES[familyIndex]} ${group.middle[middleIndex]} ${group.given[givenIndex]}`;
}

function compareCodes(left, right) {
  const a = String(left);
  const b = String(right);
  const numericA = Number(a);
  const numericB = Number(b);
  if (Number.isFinite(numericA) && Number.isFinite(numericB)) return numericA - numericB;
  return a.localeCompare(b, "vi");
}

function findCoprimeStep(size) {
  if (size <= 1) return 1;
  let step = Math.max(1, Math.floor(size * 0.301));
  while (greatestCommonDivisor(step, size) !== 1) step += 1;
  return step;
}

function greatestCommonDivisor(left, right) {
  let a = left;
  let b = right;
  while (b) [a, b] = [b, a % b];
  return a;
}
