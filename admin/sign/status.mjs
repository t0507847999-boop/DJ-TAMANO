const labels = {
  draft: 'טיוטה', awaiting_signature: 'ממתין לחתימת הלקוח', awaiting_supplier: 'ממתין לחתימת הספק',
  signed: 'חתום', expired: 'פג תוקף', cancelled: 'בוטל',
};
export const signingStatus = contract => contract.signingStatus || (contract.signedAt ? 'signed' : 'draft');
export const signingLabel = contract => labels[signingStatus(contract)] || labels.draft;
