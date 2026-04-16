/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 后端 API 根地址，不含尾斜杠。未设置时使用相对路径（依赖 dev 代理或同域部署）。 */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
