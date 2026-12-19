/** 게스트 화면 로딩 상한. 넘으면 무한 스피너 대신 오류+재시도를 보여준다. */
export const GUEST_LOAD_TIMEOUT_MS = 15_000

export class LoadTimeoutError extends Error {
  constructor() {
    super('load timeout')
    this.name = 'LoadTimeoutError'
  }
}

export function withLoadTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = GUEST_LOAD_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new LoadTimeoutError()), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}
