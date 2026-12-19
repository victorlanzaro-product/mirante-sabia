import {it,expect} from 'vitest'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createGitHub,repositoryName} from '../../src/main/github'

it('aceita apenas endereço GitHub sem credenciais',()=>{
  expect(repositoryName('git@github.com:ficticio/app.git')).toBe('ficticio/app')
  expect(repositoryName('https://github.com/ficticio/app')).toBe('ficticio/app')
  expect(repositoryName('https://github.com.exemplo.invalid/ficticio/app')).toBeUndefined()
})
it('remoto bare fictício, base publicada e gh falso',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mirante-pr-'))
  try {
    const git=(...args:string[])=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim()
    const remote=join(dir,'remoto.git')
    git('init','-q','-b','main')
    git('init','--bare','-q','-b','main',remote)
    git('remote','add','origin',remote)
    git('config','user.name','Fictício')
    git('config','user.email','teste@example.invalid')
    const commit=(value:string)=>{
      writeFileSync(join(dir,'a.txt'),value)
      git('add','a.txt')
      git('commit','-qm','Fictício')
      return git('rev-parse','HEAD')
    }
    const base=commit('base')
    git('push','-q','-u','origin','main')
    const sha=commit('entrega')
    const other=commit('local')
    const gh=join(dir,'gh')
    writeFileSync(gh,'#!/bin/sh\necho "$GIT_TERMINAL_PROMPT $GH_PROMPT_DISABLED $@" > args\ncat > corpo\necho https://github.com/ficticio/app/pull/12\n',{mode:0o755})
    await expect(createGitHub(gh+'-ausente').auth(dir)).rejects.toThrow('Instale o GitHub CLI (gh) para abrir o PR.')
    writeFileSync(gh+'-sem-login','#!/bin/sh\nexit 1\n',{mode:0o755})
    await expect(createGitHub(gh+'-sem-login').auth(dir)).rejects.toThrow('Entre no GitHub com "gh auth login".')
    const api=createGitHub(gh)
    expect(await api.base(dir,base,sha)).toBe('main')
    await expect(api.base(dir,sha,other)).rejects.toThrow('Há commits locais')
    await expect(api.base(dir,base,other)).rejects.toThrow()
    git('push','-q','-u','origin','HEAD:refs/heads/alternativa')
    expect(await api.base(dir,sha,other)).toBe('alternativa')
    expect(git('rev-parse','HEAD')).toBe(other)
    await api.push(dir,sha,'mirante/teste')
    await api.push(dir,sha,'mirante/teste')
    expect(git('--git-dir='+remote,'rev-parse','mirante/teste')).toBe(sha)
    await expect(api.push(dir,other,'mirante/teste')).rejects.toThrow('A branch mirante/teste já existe no GitHub com outro conteúdo.')
    await api.create(dir,'ficticio/app','main','mirante/teste','Teste','texto fictício')
    const args=readFileSync(join(dir,'args'),'utf8')
    for(const arg of ['0 1 pr create','--body-file -','--repo ficticio/app','--base main','--head mirante/teste']) expect(args).toContain(arg)
    expect(readFileSync(join(dir,'corpo'),'utf8')).toBe('texto fictício')
  } finally {rmSync(dir,{recursive:true,force:true})}
},20000)
it('comando que termina sem ler a entrada vale pelo código de saída, não pelo EPIPE',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mirante-epipe-'))
  try {
    const gh=join(dir,'gh')
    const body='x'.repeat(4*1024*1024)
    const create=()=>createGitHub(gh).create(dir,'ficticio/app','main','mirante/teste','Teste',body)
    writeFileSync(gh,'#!/bin/sh\necho https://github.com/ficticio/app/pull/12\n',{mode:0o755})
    expect((await create()).number).toBe(12)
    writeFileSync(gh,'#!/bin/sh\necho "motivo fictício" >&2\nexit 4\n',{mode:0o755})
    await expect(create()).rejects.toThrow('motivo fictício')
  } finally {rmSync(dir,{recursive:true,force:true})}
},20000)
