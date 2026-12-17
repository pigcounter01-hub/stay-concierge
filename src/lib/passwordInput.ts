/** 토글 후 보이기 상태. 테스트에서 동작을 검증할 수 있도록 분리했다. */
export function nextPasswordVisibility(visible: boolean): boolean {
  return !visible
}

export function passwordInputType(visible: boolean): 'password' | 'text' {
  return visible ? 'text' : 'password'
}
