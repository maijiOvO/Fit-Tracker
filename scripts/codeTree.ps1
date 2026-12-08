# 当前工作区代码的指纹（docs 除外）：把工作区连同没提交的改动放进一份临时索引，取它的 tree id。
# gym-ship 打包时写进下载页，phone-install-latest 拿它判「下载页上的包是不是当前代码」——
# 只比内容，不看 commit：打包后原样提交不会被当成新代码重打，没提交的改动也照样认得出。
# 用法：. "$PSScriptRoot\codeTree.ps1"; $tree = Get-CodeTree $repo
#
# ⚠️ 本文件必须存成 UTF-8 with BOM（PowerShell 5.1 否则按 ANSI 读中文）。

function Get-CodeTree([string]$repo) {
    # 调用方（gym-ship）设了 Stop：PS 5.1 把原生命令写 stderr 包成 ErrorRecord，git add 的
    # 「LF will be replaced by CRLF」警告就会中止整个打包。只在这个函数里放宽，警告也一并关掉
    $ErrorActionPreference = 'Continue'
    $gitDir = (& git -C $repo rev-parse --absolute-git-dir).Trim()
    $tmp = Join-Path $env:TEMP ("fitlog-tree-" + [guid]::NewGuid().ToString('N'))
    # 从真索引起步：文件状态缓存在里面，git add 不用把每个文件重新读一遍
    Copy-Item (Join-Path $gitDir 'index') $tmp
    $old = $env:GIT_INDEX_FILE
    try {
        $env:GIT_INDEX_FILE = $tmp
        & git -C $repo -c core.safecrlf=false add -A 2>$null
        & git -C $repo rm -r -q --cached --ignore-unmatch -- docs 2>$null | Out-Null
        return (& git -C $repo write-tree).Trim()
    } finally {
        $env:GIT_INDEX_FILE = $old
        Remove-Item $tmp -Force -ErrorAction SilentlyContinue
    }
}
