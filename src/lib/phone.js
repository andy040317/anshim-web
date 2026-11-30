// 휴대폰 번호 보기 좋게: 숫자만 저장된 번호(01012345678)·입력 중인 번호 → 010-1234-5678
// 서버는 숫자만 10~11자리로 저장하고 화면에는 이 형식으로 보여 줌 (구현설계서 7.5.10)
export const formatPhone = v => {
  const d = String(v || '').replace(/\D/g, '').slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
  return d.slice(0, 3) + '-' + d.slice(3, d.length - 4) + '-' + d.slice(-4);
};
