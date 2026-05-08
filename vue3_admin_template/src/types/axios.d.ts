import 'axios'

declare module 'axios' {
  export interface AxiosRequestConfig {
    skipAuth?: boolean
    skipExpireRedirect?: boolean
    _retry?: boolean
  }
}
