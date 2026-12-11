import { BaseController } from "./base.controller.js";
import { SupportService } from "../services/support.service.js";
import { UploadService } from "../services/upload.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";
import { AppError } from "../utils/app-error.util.js";
export class SupportController extends BaseController {
  constructor(service=new SupportService(),uploadService=new UploadService()){super();this.service=service;this.uploadService=uploadService;}
  create=asyncHandler(async(req,res)=>this.sendSuccess(res,{ticket:await this.service.createTicket(req.body,req.user)},"Support ticket created.",201));
  customerList=asyncHandler(async(req,res)=>this.sendSuccess(res,await this.service.customerList(req.user.id,req.query),"Support tickets retrieved."));
  customerDetail=asyncHandler(async(req,res)=>this.sendSuccess(res,await this.service.customerDetail(req.params.id,req.user.id,null,req.user),"Support ticket retrieved."));
  customerReply=asyncHandler(async(req,res)=>this.sendSuccess(res,{ticket:await this.service.reply(req.params.id,req.body,req.user)},"Message sent."));
  adminList=asyncHandler(async(req,res)=>this.sendSuccess(res,await this.service.adminList(req.query),"Support tickets retrieved."));
  staffList=asyncHandler(async(_req,res)=>this.sendSuccess(res,{items:await this.service.listStaff()},"Support staff retrieved."));
  adminDetail=asyncHandler(async(req,res)=>this.sendSuccess(res,await this.service.adminDetail(req.params.id,null,req.user),"Support ticket retrieved."));
  adminReply=asyncHandler(async(req,res)=>this.sendSuccess(res,{ticket:await this.service.reply(req.params.id,req.body,req.user)},"Message sent."));
  update=asyncHandler(async(req,res)=>this.sendSuccess(res,{ticket:await this.service.updateTicket(req.params.id,req.body,req.user)},"Support ticket updated."));
  uploadMedia=asyncHandler(async(req,res)=>{const files=req.files||[];if(!files.length)throw new AppError("Vui lòng chọn tệp đính kèm.",422,"SUPPORT_MEDIA_REQUIRED");const items=[];for(const file of files){const item=await this.uploadService.createSupportMediaPayload(file,req.user.id,req.user);items.push({...item,url:item.previewUrl,previewUrl:undefined});}return this.sendSuccess(res,{items},"Support files uploaded.",201);});
}
