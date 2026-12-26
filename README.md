# 本地题库

[在线刷题](https://jiangxian349.github.io/hcip-datacom-bank/) · [下载 ZIP](https://github.com/jiangxian349/hcip-datacom-bank/archive/refs/heads/main.zip) · [使用说明](使用说明.md)

共 7 个题库，1,314 道题，附 901 张离线图片。练习时可以按题型和章节筛选，在答题卡查看正确率。乱序练习会记住题序和位置，刷新后可以接着答。还支持背题、错题重练、收藏、模拟考试和按题型重置记录。

| 题库 | 题量 |
| --- | ---: |
| HCIP Datacom H12-821 V1.0 | 485 |
| HCIP-Datacom H12-831 V1.0 | 381 |
| H12-821 专项强化 | 81 |
| H12-821 OSPF 网络类型专项 | 22 |
| Linux 复习题库 | 100 |
| 概论客观题题库 | 219 |
| 资助知识背题 | 26 |

可在「设置 → 界面显示」中选择是否显示资助知识题库。

## Windows 离线使用

1. 安装 [Node.js](https://nodejs.org/zh-cn) 后，将 ZIP 完整解压。
2. 双击 `启动题库.vbs`，默认浏览器会打开 [本机题库](http://127.0.0.1:7788/)。无需安装 npm 依赖。
3. 关闭最后一个题库标签页约 4 秒后，电脑服务自动退出。

## 手机使用

- 直接打开[在线题库](https://jiangxian349.github.io/hcip-datacom-bank/)。
- 在可信局域网内，可在电脑上双击 `启动手机局域网服务.bat`，用手机访问引导页给出的网址。用完后关闭服务窗口。
- Android 的 Termux 环境安装 Node.js 或 Python 3 后，在项目目录运行 `bash 手机Termux启动.sh`。只在本机使用时可设置 `HOST=127.0.0.1`。

## 保留学习记录

答题记录保存在当前浏览器里。在线版和本机版使用不同的地址，进度各自保存。换电脑、浏览器或访问地址前，在「设置 → 全部科目备份」导出 JSON，再到新环境导入。正确率会根据已提交的记录恢复。

## 更新题目

修改 `data/` 下的科目 JSON 后，运行 `node build.mjs` 和 `node verify-clean.mjs`。仓库沿用 `docs/` 作为 GitHub Pages 发布目录，离线服务读取同一份页面与题库。各科原文核对方式见[使用说明](使用说明.md#八更新题库)。
