const sections = [
  { id: 'enterprise', name: '企业认证', fields: ['companyName','shortName','socialCreditCode','registeredCapital','legalRepresentative','legalRepresentativeIdNo','legalAddress','businessLicenseUrl','businessLicenseExpiresOn','idFrontUrl','idBackUrl','legalIdExpiresOn'] },
  { id: 'authorization', name: '授权认证', fields: ['authorizerName','authorizedPersonIdNo','authorizationUrl','idFrontUrl','idBackUrl'] },
  { id: 'account', name: '开户认证', fields: ['email','openingPermitUrls','agreementUrls'] },
  { id: 'road_permit', name: '道路运输经营许可', fields: ['operatorName','permitNo','expiresOn','permitImageUrl'] },
  { id: 'e_signature', name: '电子签认证', fields: ['companyName','socialCreditCode','legalName','legalIdNo','legalPhone','legalIsDelegate','authMethod'] }
]
export const certificationOptions = sections.map(({ id, name }) => ({ id, name }))
export const certificationName = (id: string) => sections.find(s => s.id === id)?.name || '公司认证'
const labels: Record<string, string> = {
  companyName:'公司全称', shortName:'公司简称', socialCreditCode:'统一社会信用代码', registeredCapital:'注册资本',
  legalRepresentative:'法定代表人', legalRepresentativeIdNo:'法人身份证号', legalAddress:'注册地址',
  businessLicenseUrl:'营业执照', businessLicenseExpiresOn:'营业执照有效期', idFrontUrl:'身份证人像面', idBackUrl:'身份证国徽面',
  legalIdExpiresOn:'法人身份证有效期', authorizerName:'授权人姓名', authorizedPersonIdNo:'被授权人身份证号',
  authorizationUrl:'授权委托书', email:'电子邮箱', openingPermitUrls:'开户许可材料', agreementUrls:'线上支付确认书',
  operatorName:'经营者名称', permitNo:'许可证号', expiresOn:'许可证有效期', permitImageUrl:'经营许可证',
  legalName:'法人姓名', legalIdNo:'法人身份证号', legalPhone:'法人手机号', legalIsDelegate:'法人是否为经办人', authMethod:'认证方式'
}
const dates: Record<string,string> = {
  businessLicenseExpiresOn:'businessLicenseLongTerm', legalIdExpiresOn:'legalIdLongTerm', expiresOn:'longTerm'
}
export function certificationFields(section: string) {
  return (sections.find(s => s.id === section)?.fields || []).map(key => ({
    key, label: labels[key], file: /Urls?$/.test(key), multiple: key.endsWith('Urls'), expiry: dates[key],
    choices: key === 'authMethod' ? [{ id: 'phone', name: '手机认证' }, { id: 'face', name: '人脸认证' }]
      : key === 'legalIsDelegate' ? [{ id: 'yes', name: '是' }, { id: 'no', name: '否' }] : []
  }))
}
export function certificationPayload(section: string, draft: Record<string,string>, paths: Record<string,string[]>) {
  const payload: Record<string, unknown> = {}
  const fields = certificationFields(section)
  if (!fields.length) return { error: '请选择认证类型' }
  for (const {key, label, file, multiple, expiry} of fields) {
    const value = draft[key]?.trim()
    if (file) {
      if (!paths[key]?.length) return { error: '请上传' + label }
      payload[key] = multiple ? paths[key] : paths[key][0]
      continue
    }
    if (expiry) {
      payload[expiry] = draft[expiry] === 'yes'
      if (payload[expiry]) { payload[key] = null; continue }
    }
    if (!value) return { error: '请填写' + label }
    if (key === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { error: '请核对电子邮箱' }
    if (key === 'legalPhone' && !/^1[3-9]\d{9}$/.test(value)) return { error: '请核对法人手机号' }
    payload[key] = key === 'legalIsDelegate' ? value === 'yes' : value
  }
  if (section === 'account') payload.agreementMode = 'upload'
  return { payload }
}
