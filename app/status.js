// 의안 처리결과를 화면용 네 단계로 묶는다. 앱과 수집 스크립트가 함께 쓴다.
export const STATUS = {
  pending: { label: '계류 중', note: '아직 심사 중이거나 처리되지 않은 의안' },
  passed: { label: '가결', note: '원안 또는 수정안으로 본회의를 통과' },
  merged: { label: '대안반영', note: '내용이 위원회 대안 등에 합쳐져 반영되고, 원래 의안은 폐기' },
  closed: { label: '폐기·철회', note: '부결, 폐기, 철회 등으로 종료' },
};
export const STATUS_KEYS = Object.keys(STATUS);

export function statusOf(result) {
  if (!result) return 'pending';
  if (/반영/.test(result)) return 'merged';
  if (/가결|채택|승인|동의/.test(result) && !/부동의|불채택|불승인/.test(result)) return 'passed';
  return 'closed';
}
