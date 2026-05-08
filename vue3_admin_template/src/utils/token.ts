const ACCESS_TOKEN_KEY = 'ACCESS_TOKEN'

export const SET_ACCESS_TOKEN = (token: string) => {
  localStorage.setItem(ACCESS_TOKEN_KEY, token)
}

export const GET_ACCESS_TOKEN = () => {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

export const REMOVE_ACCESS_TOKEN = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
}
