# 林语竹心 AI加阅读思维训练营

15天自学课程模块，服务路径 `/training/reading-thinking`。已收录15天目录、现有思维讲解、前五课真实学习公告与已知回放、前五课748个词条和57条句子拆解及五份PDF。第6至15课尚未形成的真实回放、公告和PDF如实留空，文字为已有备课导读。第五课回放当前仍需腾讯会议申请权限，未擅自添加密码。

**本仓库接入时为空仓库，尚未包含 knowledge.lyzx666.cn 线上原站代码。本项目是可挂载的训练营模块，不是已恢复的原站。** 它不会改写原站首页。正式挂到原域名仍需原站源码或网关配置；在部署成功并核验前，不能称为已上线。无需第三方npm依赖，使用Node.js 24及以上。

## 学生流程

1. 浏览15天目录，输入老师私发的个人学习码。
2. 进入雅思系统 `https://ielts.lyzx666.cn/` 独立限时做题，保留首答。
3. 观看腾讯会议回放或阅读思维讲解，二选一。
4. 查看今日学习公告及课后任务。
5. 使用 `https://wordspring.lyzx666.cn/` 背词，在课程内检索语境词义并下载本课PDF。

完成标记保存在学生当前浏览器，按学习码ID区分；它不是付费凭据，也不会读取第三方网站作答记录。浅色和深色切换不会重置进度。

## 访问保护

- 课文讲解、公告、回放链接及密码、词表、PDF均在AES-256-GCM课程包中，文件为`private/course.enc`。该文件可放仓库，但密钥不可进入Git或前端。
- 服务端解密后，只公开白名单目录字段；受保护课次接口和PDF下载每次重新验证会话与学习码状态。没有公开静态PDF目录。
- 学习码随机生成，每个学生单独一个，服务端只存scrypt加盐散列。老师确认报名后开通，可单独停用或设置有效期。15天是学习路径，不自动等于15天访问有效期。
- 会话保存在HttpOnly、SameSite=Strict Cookie中，生产环境使用Secure；会话最长7天，不超过学习码到期时间。停用码或增加其版本立即使旧会话失效（环境变量方式需同步并重启所有实例）。
- 有登录限速、同源校验、请求体限制、CSP和no-store响应。退出清除本机Cookie；不承诺远程销毁已经下载或转发的资料。
- 腾讯会议是独立平台。即使站内入口受保护，学生转发腾讯链接和观看密码后，第三方的观看权限仍由腾讯会议决定。本站不能替代该平台的定向观看控制。

目前采用**老师确认报名后发个人码**，未接自动收款，也未将99元或999元写死。不要把学习码验证说成支付验签。

## 本地操作

首次配置（已有`.local/env`时不会覆盖）：

```sh
node manage.mjs init
```

把老师的既有JSON与五份PDF打包，仅输出加密课程包：

```sh
node manage.mjs pack "教师导入JSON的绝对路径" "五份PDF所在目录"
```

`.local/env`含内容密钥，必须私下备份；丢失后无法解密已打包的课程。它与明文学习码、access.json都在Git忽略范围内，不可作为公开资源上传。

为一个已报名学生生成学习码（不设置访问到期时间）：

```sh
node manage.mjs issue
```

也可显式给一个未来ISO时刻，例如`node manage.mjs issue 2027-12-31T15:59:59Z`。命令只显示保存位置，学习码明文在`.local/student-随机ID.txt`，由老师私发。老师自用预览码也不得提交到GitHub。

启动：

```sh
node --env-file=.local/env server.mjs
```

打开`http://127.0.0.1:4317/training/reading-thinking`。部署前运行：

```sh
node --test camp.test.mjs
```

停用学习码：

```sh
node manage.mjs revoke student-对应ID
```

本地默认读取`.local/access.json`，每次请求重新读取，停用立即生效。不要在服务写入时手工截断文件，管理命令采用临时文件替换。

## 部署与接入原知识站

这是Node服务，不能直接当作静态HTML部署到GitHub Pages。部署进程的工作目录应为本仓库，启动命令`node server.mjs`。使用托管平台的HTTPS入口，配置环境变量：

| 变量 | 要求 |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_ORIGIN` | 挂载成功后的实际浏览器来源，如`https://knowledge.lyzx666.cn`；只能是origin，不含课程路径 |
| `CAMP_CONTENT_KEY` | 从本地私有配置安全传入的64位十六进制随机密钥，不可用NEXT_PUBLIC或VITE前缀 |
| `CAMP_ACCESS_RECORDS` | 学习码散列记录JSON。先执行`node manage.mjs export-access`，从私有文件复制到平台环境变量，不含明文码 |
| `PORT` | 托管平台指定端口；默认4317 |
| `HOST` | 生产默认`0.0.0.0` |

也可不设`CAMP_ACCESS_RECORDS`，改用持久化、非公开的`CAMP_ACCESS_FILE`文件。二者同时存在时环境变量优先。新增、停用或更改到期时间后，环境变量方式必须重新导出、同步并重启所有服务实例；文件方式必须保证所有实例读取同一份最新文件。一个实例的内存限速不能替代多实例统一限速；扩容时应在网关配置统一登录限速。

原站接入方式：把整个`/training/reading-thinking`路径及其子路径反向代理到此服务，保留完整路径；原站“训练”页增加同域链接。Nginx示例：

```nginx
location = /training/reading-thinking {
    proxy_pass http://127.0.0.1:4317;
    proxy_set_header Host $host;
}
location ^~ /training/reading-thinking/ {
    proxy_pass http://127.0.0.1:4317;
    proxy_set_header Host $host;
}
```

如原站是Next.js，可在已有`next.config`的rewrites中**追加**以下规则；不要覆盖原配置：

```js
{ source: '/training/reading-thinking', destination: process.env.CAMP_SERVICE_ORIGIN + '/training/reading-thinking' },
{ source: '/training/reading-thinking/:path*', destination: process.env.CAMP_SERVICE_ORIGIN + '/training/reading-thinking/:path*' }
```

`CAMP_SERVICE_ORIGIN`是老师自己的课程后端部署地址，不能填写当前同域路径以免循环。原站服务器需要能够访问它。服务端`APP_ORIGIN`仍应填学生浏览器看到的原站origin；Cookie不设置跨站Domain，按代理响应原样转发。不要用跨域iframe代替同域挂载，Strict Cookie不会支持任意跨域嵌入。课程接口及PDF响应不得在CDN缓存，须保留`Cache-Control: no-store`和`Set-Cookie`。

默认限速使用直连IP，未信任任意客户端转发头。若在可信网关后启用`TRUST_PROXY=1`，网关必须覆盖X-Forwarded-For，且应用端口不得被外部绕过网关访问；否则勿开启。

## 更新课程

用同一个密钥重新执行pack，替换加密课程包并部署即可；公开目录从同一份服务端课程内容自动提取。不要同时维护一个公开明文课程JSON。打包器按白名单剔除教师来源路径，检测到盘符路径会拒绝打包。更新真实回放时先核对腾讯会议权限与密码，缺失材料不编造。

## 验收范围

测试覆盖匿名访问、源码不泄露资料、有效学习码、错误码、登录限速、Cookie属性、篡改与过期会话、学习码撤销、PDF鉴权、缺失资料、跨站请求、课程包篡改与错误密钥。测试通过不等于原站已部署；上线后仍须使用实际域名复测匿名和已报名学生两条路径。

加密API依据[Node.js官方Crypto文档](https://nodejs.org/api/crypto.html)，HTTP行为依据[Node.js官方HTTP文档](https://nodejs.org/api/http.html)。课程思维讲解与新练习属于教学整理，不标为官方解析或已验证提分承诺。
